import type { EstadoSync, Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { emTransacao, eViolacaoUnica } from "../../infrastructure/prisma";
import { publicarEvento } from "../../infrastructure/outbox";
import { capturarErro } from "../../infrastructure/sentry";
import { BadRequestException, BusinessRuleException, ConflictException, ForbiddenException, NotFoundException } from "../../exceptions";
import { parse } from "../../shared/http";
import type { Logger } from "../../shared/logger";
import { pode, type Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import { produtoParaApi } from "../catalog/catalog.mapper";
import { atualizarProdutoSchema } from "../catalog/catalog.dto";
import type { CatalogService } from "../catalog/catalog.service";
import { despesaSchema } from "../expenses/expenses.dto";
import type { ExpensesService } from "../expenses/expenses.service";
import type { NotificationPreferenceService } from "../notifications/notification.preferences";
import { preferenciasSchema } from "../notifications/notification.preferences";
import type { NotificationService } from "../notifications/notification.service";
import { clienteApi, clienteSchema } from "../parties/parties.dto";
import { reciboSchema, vendaSchema } from "../sales/sales.dto";
import type { SalesService } from "../sales/sales.service";
import { classificarErro, limparPayload } from "./sync.conflicts";
import { codificarCursor, decodificarCursor, proximoCursor } from "./sync.cursor";
import type { ConflitoResposta, EstadoSyncResposta, OperacaoSync, PullDto, ResolverDto, ResultadoOperacao } from "./sync.dto";
import type { NovaOperacaoModelo, OperacaoPersistida } from "./sync.model";
import { SyncRepository } from "./sync.repository";

export type { ResultadoOperacao } from "./sync.dto";

interface Aplicada {
  entidadeId?: string | null;
  resultado?: unknown;
  avisos?: string[];
}

function exigir(ctx: Contexto, permissao: string): void {
  if (!pode(ctx, permissao)) throw new ForbiddenException(`Falta a permissão: ${permissao}.`);
}

/**
 * Sincronização offline-first. Princípios (ver docs/SINCRONIZACAO_OFFLINE.md):
 *  - o servidor decide a ordem e a hora oficiais; a hora do dispositivo é só informativa;
 *  - cada operação é idempotente (opId + chave natural) e tem resultado individual;
 *  - stock nunca é sincronizado como valor absoluto: só chega como movimentos (as vendas geram-nos);
 *  - preços/produtos alterados no servidor NÃO são substituídos em silêncio: geram CONFLITO.
 */
export class SyncService {
  constructor(
    private readonly db: PrismaClient,
    private readonly vendas: SalesService,
    private readonly despesas: ExpensesService,
    private readonly catalogo: CatalogService,
    private readonly notificacoes: NotificationService,
    private readonly preferencias: NotificationPreferenceService,
    private readonly log: Logger,
    private readonly repo: SyncRepository = new SyncRepository(db),
  ) {}

  // ---------------------------------------------------------------- PUSH
  async push(ctx: Contexto, deviceId: string, operacoes: OperacaoSync[]): Promise<{ resultados: ResultadoOperacao[]; horaServidor: string }> {
    const resultados: ResultadoOperacao[] = [];
    // Em série e pela ordem recebida: o dispositivo envia pela ordem de criação.
    for (const op of operacoes) resultados.push(await this.processar(ctx, deviceId, op));
    this.log.info({ deviceId, total: operacoes.length, estados: resultados.map((r) => r.estado) }, "sync push");
    return { resultados, horaServidor: new Date().toISOString() };
  }

  private async processar(ctx: Contexto, deviceId: string, op: OperacaoSync): Promise<ResultadoOperacao> {
    const tipo = `${op.entidade}.${op.operacao}`;
    // 1) Já processada? Devolve o resultado guardado (nunca reaplica).
    const anterior = await this.repo.obterOperacao(ctx.companyId, deviceId, op.opId);
    if (anterior) return this.dePersistida(anterior, op);

    try {
      if (op.utilizadorId && op.utilizadorId !== ctx.userId) throw new ForbiddenException("A operação foi criada por outro utilizador; sincronize com a sessão original.");
      const r = await this.executar(ctx, deviceId, op);
      return this.guardar(ctx, deviceId, op, tipo, "APLICADA", r.entidadeId ?? op.entidadeId, { resultado: r.resultado, avisos: r.avisos });
    } catch (e) {
      // Classificação central (sync.conflicts.ts): CONFLITO (decisão humana), REJEITADA (inválida) ou erro transitório.
      const c = classificarErro(e);
      if (c.estado !== "ERRO_TRANSITORIO") {
        const res = await this.guardar(ctx, deviceId, op, tipo, c.estado, op.entidadeId, { erro: { codigo: c.codigo, mensagem: c.mensagem, detalhes: c.detalhes } });
        if (c.estado === "CONFLITO") await this.avisarConflito(ctx, deviceId, c.codigo);
        return res;
      }
      // Falha inesperada (BD em baixo, etc.): NÃO guardamos nada; o dispositivo repete com a mesma opId.
      this.log.error({ err: e, opId: op.opId, tipo }, "erro inesperado em operação de sincronização");
      capturarErro(e, { correlationId: ctx.correlationId, userId: ctx.userId, companyId: ctx.companyId });
      return { opId: op.opId, estado: "ERRO_TEMPORARIO", entidade: op.entidade, erro: { codigo: "ERRO_TEMPORARIO", mensagem: "Falha temporária no servidor. Tente novamente." }, repetivel: true };
    }
  }

  private async executar(ctx: Contexto, deviceId: string, op: OperacaoSync): Promise<Aplicada> {
    const chave = op.idempotencyKey ?? op.opId;
    switch (`${op.entidade}.${op.operacao}`) {
      case "venda.criar": {
        const d = parse(vendaSchema, { ...op.payload, idempotencyKey: chave, deviceId, clientCreatedAt: op.criadoNoDispositivoEm });
        // Vendas offline têm de dizer que preço o dispositivo viu em cada item: assim detetamos preços alterados no servidor.
        if (d.itens.some((i) => i.precoVisto === undefined)) throw new BadRequestException("Vendas offline têm de incluir 'precoVisto' em cada item.");
        // Política: a venda já aconteceu fisicamente → aceita-se mesmo que o stock fique negativo (com aviso à gerência).
        const { venda, repetida } = await this.vendas.criar(ctx, d, { origem: "sync" });
        const avisos = repetida ? [] : await this.avisosStockNegativo(ctx, venda.id);
        return { entidadeId: venda.id, resultado: { vendaId: venda.id, numero: venda.numero, estado: venda.estado, total: venda.total }, avisos };
      }
      case "recibo.criar": {
        if (!op.entidadeId) throw new BadRequestException("Indique a fatura em 'entidadeId'.");
        const { venda } = await this.vendas.registarRecibo(ctx, op.entidadeId, parse(reciboSchema, { ...op.payload, idempotencyKey: chave }));
        return { entidadeId: venda.id, resultado: { reciboId: venda.id, numero: venda.numero } };
      }
      case "despesa.criar": {
        exigir(ctx, "despesas.registar");
        const e = await this.despesas.criar(ctx, parse(despesaSchema, op.payload), deviceId, op.opId);
        return { entidadeId: e.id, resultado: e };
      }
      case "cliente.criar": {
        const d = parse(clienteSchema, op.payload);
        const id = op.entidadeId && z.string().uuid().safeParse(op.entidadeId).success ? op.entidadeId : undefined;
        if (!id) throw new BadRequestException("Clientes criados offline precisam de um UUID em 'entidadeId'.");
        const existente = await this.repo.obterClientePorId(id);
        if (existente && existente.companyId !== ctx.companyId) throw new ConflictException("Identificador já em uso.");
        const c = existente ?? (await this.repo.criarClienteOffline({ id, companyId: ctx.companyId, name: d.nome, nif: d.nif, phone: d.telefone, email: d.email, address: d.endereco, notes: d.obs }));
        return { entidadeId: c.id, resultado: clienteApi(c) };
      }
      case "produto.atualizar": {
        exigir(ctx, "produtos.editar");
        if (!op.entidadeId) throw new BadRequestException("Indique o produto em 'entidadeId'.");
        const versao = op.versao ?? (op.payload.versao as number | undefined);
        const p = await this.catalogo.atualizarProduto(ctx, op.entidadeId, parse(atualizarProdutoSchema, { ...op.payload, versao }));
        return { entidadeId: p.id, resultado: p };
      }
      case "notificacao.marcar_lida": {
        if (!op.entidadeId) throw new BadRequestException("Indique a notificação em 'entidadeId'.");
        await this.notificacoes.marcarLida(ctx, op.entidadeId, op.payload.lida !== false);
        return { entidadeId: op.entidadeId };
      }
      case "notificacao.arquivar": {
        if (!op.entidadeId) throw new BadRequestException("Indique a notificação em 'entidadeId'.");
        await this.notificacoes.arquivar(ctx, op.entidadeId, op.payload.arquivar !== false);
        return { entidadeId: op.entidadeId };
      }
      case "preferencia.definir": {
        await this.preferencias.definir(ctx, parse(preferenciasSchema, op.payload));
        return {};
      }
      default:
        throw new BadRequestException(`Operação não suportada offline: ${op.entidade}.${op.operacao}`);
    }
  }

  /** Depois de uma venda offline, indica ao dispositivo que produtos ficaram com stock negativo (o alerta à gerência é publicado pelo SalesService). */
  private async avisosStockNegativo(ctx: Contexto, vendaId: string): Promise<string[]> {
    const produtos = await this.repo.produtosDaVenda(vendaId);
    return (await this.repo.produtosComStockNegativo(ctx.storeId, produtos)).map((id) => `STOCK_NEGATIVO:${id}`);
  }

  private async avisarConflito(ctx: Contexto, deviceId: string, motivo: string): Promise<void> {
    await emTransacao(this.db, (tx) => publicarEvento(tx, { companyId: ctx.companyId, tipo: "sync.conflict", payload: { storeId: ctx.storeId, dispositivo: deviceId.slice(0, 8), motivo } }));
  }

  private async guardar(ctx: Contexto, deviceId: string, op: OperacaoSync, tipo: string, estado: EstadoSync, entidadeId: string | null | undefined, corpo: { resultado?: unknown; avisos?: string[]; erro?: { codigo: string; mensagem: string; detalhes?: unknown } }): Promise<ResultadoOperacao> {
    const result = { resultado: corpo.resultado, avisos: corpo.avisos, erro: corpo.erro } as Prisma.InputJsonValue;
    try {
      const nova: NovaOperacaoModelo = {
        companyId: ctx.companyId, storeId: ctx.storeId, userId: ctx.userId, deviceId, opId: op.opId, type: tipo, entityId: entidadeId ?? null, status: estado,
        payload: (estado === "CONFLITO" ? { ...op, payload: limparPayload(op.payload) } : undefined) as Prisma.InputJsonValue | undefined, result, clientTime: new Date(op.criadoNoDispositivoEm),
      };
      await this.repo.criarOperacao(nova);
    } catch (e) {
      // Pedido duplicado em paralelo: o outro venceu; devolvemos o que ficou guardado.
      if (eViolacaoUnica(e)) {
        const a = await this.repo.obterOperacaoOuFalhar(ctx.companyId, deviceId, op.opId);
        return this.dePersistida(a, op);
      }
      throw e;
    }
    return { opId: op.opId, estado, entidade: op.entidade, entidadeId: entidadeId ?? null, resultado: corpo.resultado, avisos: corpo.avisos, erro: corpo.erro, repetivel: false };
  }

  private dePersistida(a: OperacaoPersistida, op: OperacaoSync): ResultadoOperacao {
    const r = (a.result ?? {}) as { resultado?: unknown; avisos?: string[]; erro?: ResultadoOperacao["erro"] };
    // Operação já aplicada: o dispositivo recebe DUPLICADA (sucesso, sem novo efeito). Rejeitada/conflito mantêm-se.
    const estado: EstadoSyncResposta = a.status === "APLICADA" ? "DUPLICADA" : a.status;
    return { opId: op.opId, estado, entidade: op.entidade, entidadeId: a.entityId, resultado: r.resultado, avisos: r.avisos, erro: r.erro, repetivel: false };
  }

  // ---------------------------------------------------------------- PULL
  async pull(ctx: Contexto, q: PullDto) {
    const desde = decodificarCursor(q.cursor);
    const agora = new Date();
    const quer = (e: string) => !q.entidades || q.entidades.split(",").map((s) => s.trim()).includes(e);
    let truncadoEm: Date | null = null;
    const registar = (n: number, ultimo?: Date) => {
      // Se uma entidade encheu a página, o cursor fica no último registo dela e `temMais` = true.
      if (n >= q.limite && ultimo && (!truncadoEm || ultimo < truncadoEm)) truncadoEm = ultimo;
    };
    const saida: Record<string, unknown> = {};

    if (quer("produtos")) {
      const ps = await this.repo.produtosAlterados(ctx.companyId, ctx.storeId, desde, q.limite);
      registar(ps.length, ps.at(-1)?.updatedAt);
      saida.produtos = ps.map((p) => produtoParaApi(p, ctx.storeId));
    }
    if (quer("clientes")) {
      const cs = await this.repo.clientesAlterados(ctx.companyId, desde, q.limite);
      registar(cs.length, cs.at(-1)?.updatedAt);
      saida.clientes = cs.map(clienteApi);
    }
    // Categorias e taxas são poucas: vão sempre completas (assim as remoções também chegam ao dispositivo).
    if (quer("categorias")) saida.categorias = (await this.catalogo.listarCategorias(ctx));
    if (quer("taxas")) saida.taxas = (await this.catalogo.listarTaxas(ctx));
    if (quer("notificacoes")) {
      const ns = await this.repo.notificacoesAlteradas(ctx.companyId, ctx.userId, desde, q.limite);
      registar(ns.length, ns.at(-1)?.updatedAt);
      saida.notificacoes = ns.map((r) => ({ id: r.notification.id, tipo: r.notification.type, titulo: r.notification.title, corpo: r.notification.body, prioridade: r.notification.priority, criadaEm: r.notification.createdAt.toISOString(), lida: r.readAt !== null, arquivada: r.archivedAt !== null }));
    }
    return { ...saida, cursor: proximoCursor(agora, truncadoEm), temMais: truncadoEm !== null, horaServidor: agora.toISOString(), aviso: "O stock apresentado pode estar desatualizado: outros dispositivos podem ter vendido depois desta hora." };
  }

  // ---------------------------------------------------------------- STATUS
  async estado(ctx: Contexto, deviceId?: string) {
    const desde = new Date(Date.now() - 24 * 3_600_000);
    const [porEstado, conflitos, ultimo] = await Promise.all([
      this.repo.contagemPorEstado(ctx.companyId, ctx.storeId, desde, deviceId),
      this.repo.contarConflitos(ctx.companyId),
      deviceId ? this.repo.ultimaOperacaoDoDispositivo(ctx.companyId, deviceId) : null,
    ]);
    return {
      horaServidor: new Date().toISOString(),
      ultimaSincronizacaoDispositivo: ultimo?.toISOString() ?? null,
      ultimas24h: Object.fromEntries(porEstado.map((g) => [g.status, g._count])),
      conflitosAbertos: conflitos,
      cursorAtual: codificarCursor(new Date(Date.now() - 30_000)),
    };
  }

  // ---------------------------------------------------------------- Conflitos
  async conflitos(ctx: Contexto): Promise<ConflitoResposta[]> {
    const ops = await this.repo.listarConflitos(ctx.companyId);
    return ops.map((o) => ({ id: o.id, opId: o.opId, tipo: o.type, dispositivo: o.deviceId, utilizadorId: o.userId, criadaNoDispositivoEm: o.clientTime?.toISOString() ?? null, recebidaEm: o.serverTime.toISOString(), detalhe: (o.result as { erro?: unknown } | null)?.erro ?? null }));
  }

  /**
   * Resolução de conflitos (gerência):
   *  - DESCARTAR: a operação passa a REJEITADA (fica registada; nada é aplicado).
   *  - APLICAR: venda → o gerente confirma os pagamentos realmente recebidos e a venda é criada com os preços do SERVIDOR;
   *             produto → a alteração é reaplicada sobre a versão atual do servidor.
   */
  async resolver(ctx: Contexto, id: string, d: ResolverDto) {
    const op = await this.repo.obterConflito(ctx.companyId, id);
    if (!op) throw new NotFoundException("Conflito não encontrado.");
    const original = op.payload as unknown as OperacaoSync | null;
    if (d.acao === "DESCARTAR" || !original) {
      await this.repo.atualizarEstadoOperacao(id, "REJEITADA");
      await auditar(this.db, ctx, { acao: "sync.conflito_descartado", entidade: "SyncOperation", entidadeId: id, depois: { tipo: op.type } });
      return { estado: "REJEITADA" };
    }
    // A operação é executada em nome do utilizador original (a venda continua a ser dele).
    const autor = await this.repo.obterUtilizadorAtivo(ctx.companyId, op.userId);
    if (!autor) throw new BusinessRuleException("O utilizador que criou a operação já não está ativo.");
    const ctxAutor: Contexto = { ...ctx, userId: autor.id, storeId: op.storeId };
    let resultado: unknown;
    if (original.entidade === "venda") {
      if (!d.pagamentos?.length) throw new BadRequestException("Indique os pagamentos realmente recebidos.");
      const dados = parse(vendaSchema, { ...original.payload, idempotencyKey: original.idempotencyKey ?? original.opId, deviceId: op.deviceId, pagamentos: d.pagamentos });
      // O gerente aceita os preços ATUAIS do servidor (o conflito era o preço divergente).
      const { venda } = await this.vendas.criar(ctxAutor, dados, { origem: "sync", aceitarPrecoServidor: true });
      resultado = { vendaId: venda.id, numero: venda.numero };
    } else if (original.entidade === "produto" && original.entidadeId) {
      const atual = await this.repo.obterProdutoOuFalhar(ctx.companyId, original.entidadeId);
      resultado = await this.catalogo.atualizarProduto(ctx, original.entidadeId, parse(atualizarProdutoSchema, { ...original.payload, versao: atual.version }));
    } else {
      throw new BusinessRuleException("Este tipo de conflito só pode ser descartado.");
    }
    await this.repo.atualizarEstadoOperacao(id, "APLICADA", { resultado, resolvidoPor: ctx.userId } as Prisma.InputJsonValue);
    await auditar(this.db, ctx, { acao: "sync.conflito_aplicado", entidade: "SyncOperation", entidadeId: id, depois: { tipo: op.type } });
    return { estado: "APLICADA", resultado };
  }
}
