import type { Prisma, PrismaClient } from "@prisma/client";
import { emTransacao, type Tx } from "../../infrastructure/prisma";
import { NotFoundException } from "../../exceptions";
import { paginado } from "../../shared/pagination";
import type { Contexto } from "../../shared/types";
import { definicaoDoEvento } from "./notification.catalog";
import type { NotificationAuditService } from "./notification.audit";
import type { ComunicadoDto, EventoOutbox, ListaNotificacoesDto } from "./notification.dto";
import type { DestinatarioComNotificacao } from "./notification.model";
import { resolverCanais } from "./notification.preferences";
import { NotificationRepository } from "./notification.repository";
import { variaveisDoPayload, type NotificationTemplateService } from "./notification.templates";

export type { EventoOutbox } from "./notification.dto";
export { listaNotificacoesSchema } from "./notification.dto";

const apiRecipient = (r: DestinatarioComNotificacao) => ({
  id: r.notification.id,
  tipo: r.notification.type,
  titulo: r.notification.title,
  corpo: r.notification.body,
  prioridade: r.notification.priority,
  categoria: definicaoDoEvento(r.notification.type)?.categoria ?? "sistema",
  rota: definicaoDoEvento(r.notification.type)?.rota ?? null,
  dados: r.notification.data,
  criadaEm: r.notification.createdAt.toISOString(),
  lida: r.readAt !== null,
  lidaEm: r.readAt?.toISOString() ?? null,
  arquivada: r.archivedAt !== null,
});

export class NotificationService {
  constructor(
    private readonly db: PrismaClient,
    private readonly templates: NotificationTemplateService,
    private readonly auditoria: NotificationAuditService,
    private readonly repo = new NotificationRepository(db),
  ) {}

  // ------------------------------------------------------------ Criação a partir de um evento da outbox
  /**
   * Transforma um evento de domínio em Notificação + destinatários + entregas, tudo numa transação.
   * Idempotente: o `dedupeKey` único impede notificações repetidas se o evento for reprocessado.
   */
  async criarDeEvento(tx: Tx, ev: EventoOutbox, dedupeKey?: string | null): Promise<{ criada: boolean }> {
    const def = definicaoDoEvento(ev.kind);
    if (!def) throw new Error(`Evento sem definição no catálogo: ${ev.kind}`);
    const repo = this.repo.withTx(tx);
    const payload = (ev.payload ?? {}) as Record<string, unknown>;
    const chave = dedupeKey ?? `outbox:${ev.id}`;
    if (await repo.existePorDedupe(ev.companyId, chave)) return { criada: false };

    // Destinatários: utilizadores ativos da empresa (e da loja do evento) com os papéis do catálogo.
    const storeId = typeof payload.storeId === "string" ? payload.storeId : null;
    const idUtilizador = def.incluirUtilizadorDoEvento && typeof payload.userId === "string" ? payload.userId : null;
    const alvo = payload.destinatarios === "todos" || def.tipo === "announcement";
    const utilizadores = await repo.utilizadoresDestino(ev.companyId, def.papeis, storeId, idUtilizador);
    if (utilizadores.length === 0) return { criada: false };

    const vars = variaveisDoPayload(payload);
    const interno = await this.templates.renderizar(ev.companyId, ev.kind, "INTERNAL", vars);
    const prioridade = typeof payload.prioridade === "string" && ["LOW", "NORMAL", "HIGH", "CRITICAL"].includes(payload.prioridade) && def.tipo === "announcement" ? (payload.prioridade as typeof def.prioridade) : def.prioridade;

    const prefs = await repo.preferenciasDeUtilizadores(utilizadores.map((u) => u.id));
    const planos = utilizadores.map((u) => ({ u, canais: resolverCanais(def, prioridade, prefs.filter((p) => p.userId === u.id), { temEmail: !!u.email, temTelefone: !!u.phone }) })).filter((p) => p.canais.length > 0);
    if (planos.length === 0 && !alvo) return { criada: false };

    const n = await repo.criarNotificacao({ companyId: ev.companyId, storeId, type: ev.kind, title: interno.titulo, body: interno.corpo, priority: prioridade, data: { ...payload, rota: def.rota ?? null } as Prisma.InputJsonValue, dedupeKey: chave });
    for (const { u, canais } of planos) {
      const rec = await repo.criarDestinatario(n.id, u.id);
      for (const canal of canais) await repo.criarEntrega({ companyId: ev.companyId, notificationId: n.id, recipientId: rec.id, canal });
    }
    await this.auditoria.registar(tx, { companyId: ev.companyId, notificationId: n.id, acao: "criada", detalhe: `${ev.kind} → ${planos.length} destinatário(s)` });
    return { criada: true };
  }

  // ------------------------------------------------------------ Consulta (utilizador autenticado)
  async listar(ctx: Contexto, q: ListaNotificacoesDto) {
    const { itens, total } = await this.repo.listarDoUtilizador(ctx, q);
    let lista = itens.map(apiRecipient);
    // Filtro por categoria (derivada do tipo no catálogo).
    if (q.categoria) lista = lista.filter((n) => n.categoria === q.categoria);
    return paginado(lista, total, q);
  }

  async contarNaoLidas(ctx: Contexto) {
    return { naoLidas: await this.repo.contarNaoLidas(ctx) };
  }

  /** Marca como lida/não lida. Idempotente: repetir não muda nada (importante para o sync offline). */
  async marcarLida(ctx: Contexto, notificationId: string, lida = true) {
    const r = await this.destinatario(ctx, notificationId);
    if ((r.readAt !== null) === lida) return;
    await this.repo.atualizarDestinatario(r.id, { readAt: lida ? new Date() : null });
  }

  async marcarTodasLidas(ctx: Contexto) {
    return { atualizadas: await this.repo.marcarTodasLidas(ctx) };
  }

  async arquivar(ctx: Contexto, notificationId: string, arquivar = true) {
    const r = await this.destinatario(ctx, notificationId);
    if ((r.archivedAt !== null) === arquivar) return;
    await this.repo.atualizarDestinatario(r.id, { archivedAt: arquivar ? new Date() : null, ...(arquivar && !r.readAt ? { readAt: new Date() } : {}) });
  }

  private async destinatario(ctx: Contexto, notificationId: string) {
    const r = await this.repo.destinatarioDoUtilizador(ctx, notificationId);
    if (!r) throw new NotFoundException("Notificação não encontrada.");
    return r;
  }

  /** Comunicado administrativo: vai para a outbox e segue o mesmo caminho dos restantes eventos. */
  async publicarComunicado(ctx: Contexto, d: ComunicadoDto) {
    await emTransacao(this.db, async (tx) => {
      await this.repo.withTx(tx).criarOutbox({ companyId: ctx.companyId, kind: "announcement", payload: { titulo: d.titulo, mensagem: d.mensagem, prioridade: d.prioridade, storeId: ctx.storeId, destinatarios: "todos" } });
      await this.auditoria.registar(tx, { companyId: ctx.companyId, acao: "comunicado.publicado", actorUserId: ctx.userId, detalhe: d.titulo });
    });
  }
}
