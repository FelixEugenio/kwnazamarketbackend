import type { CanalNotificacao, EstadoEntrega, Prisma, PrismaClient } from "@prisma/client";
import { env } from "../../config/env";
import type { EmailQueue } from "../../infrastructure/emailQueue";
import { publicarEvento } from "../../infrastructure/outbox";
import { capturarErro } from "../../infrastructure/sentry";
import { BusinessRuleException, ConflictException, NotFoundException } from "../../exceptions";
import type { Logger } from "../../shared/logger";
import { paginado } from "../../shared/pagination";
import type { Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import type { CanalNotificacaoImpl, ResultadoCanal } from "./channels";
import type { NotificationAuditService } from "./notification.audit";
import type { EntregasListaDto, WebhookEntregaDto } from "./notification.dto";
import { NotificationRepository } from "./notification.repository";
import { atingiuLimite, calcularBackoff, exigirTransicao, transicaoValida } from "./notification.types";
import { variaveisDoPayload, type NotificationTemplateService } from "./notification.templates";

export { entregasListaSchema, webhookEntregaSchema } from "./notification.dto";

type CanaisMap = Record<CanalNotificacao, CanalNotificacaoImpl>;

export class NotificationDispatcher {
  constructor(
    private readonly db: PrismaClient,
    private readonly canais: CanaisMap,
    private readonly templates: NotificationTemplateService,
    private readonly auditoria: NotificationAuditService,
    private readonly log: Logger,
    /** Fila de emails em background (BullMQ). null = envia diretamente neste processo. */
    private readonly filaEmail: EmailQueue | null = null,
    private readonly repo = new NotificationRepository(db),
  ) {}

  /** Entregas que ficaram em PROCESSING (worker caiu a meio) voltam à fila. */
  async recuperarPresas(): Promise<number> {
    const limite = new Date(Date.now() - env().NOTIFICATION_LOCK_TIMEOUT_MS);
    const r = await this.repo.recuperarEntregasPresas(limite);
    if (r) this.log.warn({ count: r }, "entregas presas recuperadas");
    return r;
  }

  /**
   * Reivindica um lote com FOR UPDATE SKIP LOCKED: vários workers em paralelo nunca pegam na mesma entrega.
   * O UPDATE já incrementa `attempts` e marca PROCESSING numa só instrução atómica.
   */
  private async reivindicar(limite: number, canais: CanalNotificacao[]): Promise<{ id: string; attempts: number }[]> {
    return this.repo.reivindicarEntregas(limite, canais);
  }

  /**
   * SMS é sempre enviado aqui. Email: com fila (BullMQ) é entregue ao worker da fila; sem fila — ou se o
   * Redis falhar — é enviado diretamente (a notificação nunca fica parada por causa da infraestrutura de fila).
   */
  async processarLote(limite = 20): Promise<number> {
    await this.recuperarPresas();
    const filaAtiva = this.filaEmail !== null;
    const diretas = await this.reivindicar(limite, filaAtiva ? ["SMS"] : ["EMAIL", "SMS"]);
    for (const d of diretas) await this.processarSegura(d.id);

    let paraFila = 0;
    if (this.filaEmail) {
      try {
        // Não reivindica mais do que a fila aguenta: entregas à espera na fila continuam "PROCESSING" e
        // não devem expirar o bloqueio por acumulação.
        const folga = Math.max(0, env().EMAIL_QUEUE_CONCURRENCY * 4 - (await this.filaEmail.pendentes()));
        const emails = await this.reivindicar(Math.min(limite, folga), ["EMAIL"]);
        if (emails.length > 0) {
          try {
            await this.filaEmail.enfileirar(emails.map((x) => ({ entregaId: x.id, tentativa: x.attempts })));
            paraFila = emails.length;
          } catch (err) {
            this.log.warn({ err: (err as Error).message }, "fila de emails indisponível; envio direto");
            for (const x of emails) await this.processarSegura(x.id);
            paraFila = emails.length;
          }
        }
      } catch (err) {
        // Falha só a ler o estado da fila: nada foi reivindicado; tenta no próximo ciclo.
        this.log.warn({ err: (err as Error).message }, "não foi possível consultar a fila de emails");
      }
    }
    return diretas.length + paraFila;
  }

  /** Executa uma entrega sem nunca lançar (usado pelo ciclo direto e pelo worker BullMQ). */
  async processarSegura(id: string): Promise<void> {
    try {
      await this.processarEntrega(id);
    } catch (e) {
      // Falha inesperada (ex.: BD): a entrega fica PROCESSING e será recuperada pelo temporizador.
      this.log.error({ err: e, entregaId: id }, "erro ao processar entrega");
      capturarErro(e, {});
    }
  }

  /** Renderiza e envia uma entrega que esteja PROCESSING. Idempotente: se já não está PROCESSING (job duplicado), ignora. */
  async processarEntrega(id: string): Promise<void> {
    const e = await this.repo.entregaCompleta(id);
    if (!e || e.status !== "PROCESSING") return;
    const user = await this.repo.contactoDoUtilizador(e.recipient.userId);
    if (!user || !user.active) return this.finalizar(e.id, e.channel, "PROCESSING", { status: "CANCELLED", lastError: "destinatário inativo" }, e.companyId, e.notificationId);

    // Controlo de custos: limite diário de SMS por empresa.
    if (e.channel === "SMS") {
      const hoje = new Date(); hoje.setUTCHours(0, 0, 0, 0);
      const enviados = await this.repo.contarSmsEnviadosDesde(e.companyId, hoje);
      if (enviados >= env().SMS_DAILY_LIMIT) return this.finalizar(e.id, e.channel, "PROCESSING", { status: "CANCELLED", lastError: "limite diário de SMS atingido" }, e.companyId, e.notificationId);
    }

    const payload = (e.notification.data ?? {}) as Record<string, unknown>;
    let conteudo;
    try {
      conteudo = await this.templates.renderizar(e.companyId, e.notification.type, e.channel, variaveisDoPayload(payload));
    } catch (err) {
      // Modelo inválido nunca melhora com repetições: falha definitiva.
      return this.falhar(e, `modelo inválido: ${(err as Error).message}`.slice(0, 200), true);
    }
    const destino = e.channel === "EMAIL" ? user.email : user.phone;
    const r = await this.comTimeout(this.canais[e.channel].enviar({ entregaId: e.id, titulo: conteudo.titulo, corpo: conteudo.corpo, html: conteudo.html, texto: conteudo.texto, destino }));
    if (r.resultado === "ENVIADO") {
      await this.finalizar(e.id, e.channel, "PROCESSING", { status: "SENT", providerMessageId: r.providerMessageId, destinationMasked: r.destinoMascarado, sentAt: new Date(), lastError: null }, e.companyId, e.notificationId, "entrega.enviada");
    } else if (r.resultado === "ENTREGUE") {
      await this.finalizar(e.id, e.channel, "PROCESSING", { status: "DELIVERED", deliveredAt: new Date() }, e.companyId, e.notificationId, "entrega.entregue");
    } else {
      await this.falhar(e, r.erro, r.permanente, r.destinoMascarado);
    }
  }

  private async comTimeout(p: Promise<ResultadoCanal>): Promise<ResultadoCanal> {
    const ms = env().NOTIFICATION_SEND_TIMEOUT_MS + 1000;
    let timer: NodeJS.Timeout | undefined;
    const limite = new Promise<ResultadoCanal>((res) => {
      timer = setTimeout(() => res({ resultado: "FALHA", erro: "timeout no envio", permanente: false }), ms);
    });
    try {
      return await Promise.race([p, limite]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Falha: permanente ou limite de tentativas → FAILED (+ alerta aos administradores); caso contrário reagenda com backoff. */
  private async falhar(e: Prisma.NotificationDeliveryGetPayload<{ include: { notification: true; recipient: true } }>, erro: string, permanente: boolean, destinoMascarado?: string) {
    const terminal = permanente || atingiuLimite(e.attempts, env().NOTIFICATION_MAX_ATTEMPTS);
    if (!terminal) {
      const espera = calcularBackoff(e.attempts);
      exigirTransicao("PROCESSING", "PENDING", e.channel);
      await this.repo.atualizarEntrega(e.id, { status: "PENDING", lockedAt: null, lastError: erro, nextAttemptAt: new Date(Date.now() + espera), destinationMasked: destinoMascarado });
      await this.auditoria.registar(this.db, { companyId: e.companyId, notificationId: e.notificationId, deliveryId: e.id, acao: "entrega.repetir", detalhe: `${erro} (tentativa ${e.attempts}; nova tentativa em ${Math.round(espera / 1000)}s)` });
      this.log.warn({ entregaId: e.id, canal: e.channel, tentativa: e.attempts }, "entrega falhou; será repetida");
      return;
    }
    await this.finalizar(e.id, e.channel, "PROCESSING", { status: "FAILED", lastError: erro, destinationMasked: destinoMascarado }, e.companyId, e.notificationId, "entrega.falhou");
    this.log.error({ entregaId: e.id, canal: e.channel, erro }, "entrega falhada definitivamente");
    // Alerta aos administradores (sem recursão: falha na notificação de falha não gera novo alerta).
    if (e.notification.type !== "notification.delivery_failed") {
      await publicarEvento(this.db, { companyId: e.companyId, tipo: "notification.delivery_failed", payload: { canal: e.channel, erro }, dedupeKey: `notification.delivery_failed:${e.id}` });
    }
  }

  private async finalizar(id: string, canal: CanalNotificacao, de: EstadoEntrega, dados: Prisma.NotificationDeliveryUpdateInput & { status: EstadoEntrega }, companyId: string, notificationId: string, acao = "entrega.atualizada") {
    exigirTransicao(de, dados.status, canal);
    await this.repo.atualizarEntrega(id, { ...dados, lockedAt: null });
    await this.auditoria.registar(this.db, { companyId, notificationId, deliveryId: id, acao, detalhe: dados.status });
  }

  // ------------------------------------------------------------ Webhooks de entrega do fornecedor
  /**
   * Idempotente: webhooks duplicados ou fora de ordem são ignorados pela máquina de estados
   * (ex.: DELIVERED depois de DELIVERED, ou FAILED depois de DELIVERED, não alteram nada).
   */
  async processarWebhook(canal: "EMAIL" | "SMS", d: WebhookEntregaDto): Promise<{ aplicado: boolean }> {
    const e = await this.repo.entregaPorMensagemExterna(canal, d.providerMessageId);
    if (!e) return { aplicado: false }; // desconhecido (não revelamos nada ao chamador)
    const alvo: EstadoEntrega = d.estado === "DELIVERED" ? "DELIVERED" : "FAILED";
    if (!transicaoValida(e.status, alvo, canal)) return { aplicado: false };
    const ok = await this.repo.atualizarEntregaSeEstado(e.id, e.status, alvo === "DELIVERED" ? { status: "DELIVERED", deliveredAt: new Date() } : { status: "FAILED", lastError: `${d.estado}: ${d.motivo ?? "sem detalhe"}`.slice(0, 200) });
    if (ok) await this.auditoria.registar(this.db, { companyId: e.companyId, notificationId: e.notificationId, deliveryId: e.id, acao: `webhook.${d.estado.toLowerCase()}` });
    return { aplicado: ok };
  }

  // ------------------------------------------------------------ Administração
  async listarAdmin(ctx: Contexto, q: EntregasListaDto) {
    const { itens, total } = await this.repo.listarEntregasAdmin(ctx.companyId, q);
    return paginado(itens.map((e) => ({ id: e.id, notificacaoId: e.notificationId, tipo: e.notification.type, titulo: e.notification.title, prioridade: e.notification.priority, canal: e.channel, estado: e.status, tentativas: e.attempts, proximaTentativa: e.nextAttemptAt.toISOString(), ultimoErro: e.lastError, destino: e.destinationMasked, idExterno: e.providerMessageId, enviadaEm: e.sentAt?.toISOString() ?? null, entregueEm: e.deliveredAt?.toISOString() ?? null, criadaEm: e.createdAt.toISOString() })), total, q);
  }

  /** Reprocessamento administrativo (com auditoria): só entregas FAILED ou CANCELLED da própria empresa. */
  async reprocessar(ctx: Contexto, id: string) {
    const e = await this.repo.entregaDaEmpresa(ctx.companyId, id);
    if (!e) throw new NotFoundException("Entrega não encontrada.");
    if (e.channel === "INTERNAL") throw new BusinessRuleException("As entregas internas não são reprocessáveis.");
    if (e.status !== "FAILED" && e.status !== "CANCELLED") throw new BusinessRuleException("Só entregas falhadas ou canceladas podem ser reprocessadas.");
    const ok = await this.repo.atualizarEntregaSeEstado(id, e.status, { status: "PENDING", attempts: 0, nextAttemptAt: new Date(), lockedAt: null });
    if (!ok) throw new ConflictException("A entrega mudou de estado entretanto.");
    await this.auditoria.registar(this.db, { companyId: ctx.companyId, notificationId: e.notificationId, deliveryId: id, acao: "entrega.reprocessada", actorUserId: ctx.userId });
    await auditar(this.db, ctx, { acao: "notificacao.entrega_reprocessada", entidade: "NotificationDelivery", entidadeId: id, antes: { estado: e.status } });
  }

  async metricas(ctx: Contexto) {
    const m = await this.repo.metricas(ctx.companyId);
    const atrasoS = (d?: Date) => (d ? Math.max(0, Math.round((Date.now() - d.getTime()) / 1000)) : 0);
    return {
      entregas: m.porEstado.map((g) => ({ canal: g.channel, estado: g.status, quantidade: g._count })),
      atrasoMaisAntigaPendenteSegundos: atrasoS(m.maisAntiga),
      outbox: { pendentes: m.pendentes, falhadas: m.falhadas, atrasoMaisAntigoSegundos: atrasoS(m.maisAntigo) },
    };
  }
}
