import type { CanalNotificacao, EstadoEntrega, Notification, NotificationPreference, NotificationRecipient, PrioridadeNotificacao, Prisma, PrismaClient, Papel } from "@prisma/client";
import type { Db } from "../../infrastructure/prisma";
import { skipTake } from "../../shared/pagination";
import type { EntregasListaDto, ListaNotificacoesDto } from "./notification.dto";
import type { DestinatarioComNotificacao, EntregaAdmin, EntregaCompleta, LinhaOutbox, NotificacaoCritica, ReivindicadaModelo, UtilizadorDestino } from "./notification.model";

const intervaloDatas = (de?: string, ate?: string) =>
  de || ate ? { createdAt: { ...(de ? { gte: new Date(`${de}T00:00:00.000Z`) } : {}), ...(ate ? { lte: new Date(`${ate}T23:59:59.999Z`) } : {}) } } : {};

/**
 * Acesso a dados de todo o módulo de notificações: notificações, destinatários, entregas, outbox e preferências.
 * Recebe um `Db` (cliente ou transação) — `withTx(tx)` devolve uma cópia ligada à transação.
 */
export class NotificationRepository {
  constructor(private readonly db: Db) {}

  withTx(tx: Db): NotificationRepository {
    return new NotificationRepository(tx);
  }

  private get cliente(): PrismaClient {
    return this.db as PrismaClient;
  }

  // ------------------------------------------------------------ Notificações e destinatários
  async existePorDedupe(companyId: string, dedupeKey: string): Promise<boolean> {
    return !!(await this.db.notification.findFirst({ where: { companyId, dedupeKey }, select: { id: true } }));
  }

  utilizadoresDestino(companyId: string, papeis: Papel[], storeId: string | null, userId: string | null): Promise<UtilizadorDestino[]> {
    return this.db.user.findMany({
      where: { companyId, active: true, OR: [{ role: { in: papeis }, ...(storeId ? { storeId } : {}) }, ...(userId ? [{ id: userId }] : [])] },
      select: { id: true, email: true, phone: true },
    });
  }

  criarNotificacao(data: Prisma.NotificationUncheckedCreateInput): Promise<Notification> {
    return this.db.notification.create({ data });
  }

  criarDestinatario(notificationId: string, userId: string): Promise<NotificationRecipient> {
    return this.db.notificationRecipient.create({ data: { notificationId, userId } });
  }

  async criarEntrega(d: { companyId: string; notificationId: string; recipientId: string; canal: CanalNotificacao }): Promise<void> {
    // INTERNAL fica logo DELIVERED (está na base de dados); os outros esperam pelo dispatcher.
    const interno = d.canal === "INTERNAL";
    await this.db.notificationDelivery.create({
      data: { companyId: d.companyId, notificationId: d.notificationId, recipientId: d.recipientId, channel: d.canal, status: interno ? "DELIVERED" : "PENDING", deliveredAt: interno ? new Date() : null },
    });
  }

  private filtroDestinatarios(ctx: { userId: string; companyId: string }, q: ListaNotificacoesDto): Prisma.NotificationRecipientWhereInput {
    return {
      userId: ctx.userId,
      notification: { companyId: ctx.companyId, ...(q.prioridade ? { priority: q.prioridade } : {}), ...intervaloDatas(q.de, q.ate) },
      ...(q.estado === "nao_lidas" ? { readAt: null, archivedAt: null } : q.estado === "lidas" ? { readAt: { not: null }, archivedAt: null } : q.estado === "arquivadas" ? { archivedAt: { not: null } } : { archivedAt: null }),
    };
  }

  async listarDoUtilizador(ctx: { userId: string; companyId: string }, q: ListaNotificacoesDto): Promise<{ itens: DestinatarioComNotificacao[]; total: number }> {
    const where = this.filtroDestinatarios(ctx, q);
    const [itens, total] = await Promise.all([
      this.db.notificationRecipient.findMany({ where, include: { notification: true }, orderBy: { notification: { createdAt: "desc" } }, ...skipTake(q) }),
      this.db.notificationRecipient.count({ where }),
    ]);
    return { itens, total };
  }

  contarNaoLidas(ctx: { userId: string; companyId: string }): Promise<number> {
    return this.db.notificationRecipient.count({ where: { userId: ctx.userId, readAt: null, archivedAt: null, notification: { companyId: ctx.companyId } } });
  }

  destinatarioDoUtilizador(ctx: { userId: string; companyId: string }, notificationId: string): Promise<NotificationRecipient | null> {
    // Só o próprio destinatário (da própria empresa) pode alterar o estado.
    return this.db.notificationRecipient.findFirst({ where: { notificationId, userId: ctx.userId, notification: { companyId: ctx.companyId } } });
  }

  async atualizarDestinatario(id: string, data: Prisma.NotificationRecipientUpdateInput): Promise<void> {
    await this.db.notificationRecipient.update({ where: { id }, data });
  }

  async marcarTodasLidas(ctx: { userId: string; companyId: string }): Promise<number> {
    const r = await this.db.notificationRecipient.updateMany({ where: { userId: ctx.userId, readAt: null, notification: { companyId: ctx.companyId } }, data: { readAt: new Date() } });
    return r.count;
  }

  // ------------------------------------------------------------ Outbox
  async criarOutbox(d: { companyId: string; kind: string; payload: Prisma.InputJsonValue }): Promise<void> {
    await this.db.notificationOutbox.create({ data: d });
  }

  async recuperarOutboxPresa(limite: Date): Promise<number> {
    const r = await this.db.notificationOutbox.updateMany({ where: { status: "PROCESSING", lockedAt: { lt: limite } }, data: { status: "PENDING", lockedAt: null, nextAttemptAt: new Date() } });
    return r.count;
  }

  /** Reivindicação atómica com SKIP LOCKED: vários workers podem correr sem duplicar eventos. */
  reivindicarOutbox(limite: number): Promise<LinhaOutbox[]> {
    return this.cliente.$queryRaw<LinhaOutbox[]>`
      UPDATE "NotificationOutbox" SET status = 'PROCESSING', "lockedAt" = now(), attempts = attempts + 1
      WHERE id IN (
        SELECT id FROM "NotificationOutbox" WHERE status = 'PENDING' AND "nextAttemptAt" <= now()
        ORDER BY "createdAt" LIMIT ${limite} FOR UPDATE SKIP LOCKED)
      RETURNING id, "companyId", kind, payload, "dedupeKey", attempts`;
  }

  async falharOutbox(id: string, erro: string): Promise<void> {
    await this.db.notificationOutbox.update({ where: { id }, data: { status: "FAILED", lockedAt: null, lastError: erro } });
  }

  async reagendarOutbox(id: string, erro: string, proxima: Date): Promise<void> {
    await this.db.notificationOutbox.update({ where: { id }, data: { status: "PENDING", lockedAt: null, lastError: erro, nextAttemptAt: proxima } });
  }

  async concluirOutbox(id: string): Promise<void> {
    await this.db.notificationOutbox.update({ where: { id }, data: { status: "DONE", processedAt: new Date(), lockedAt: null, lastError: null } });
  }

  async reprocessarOutbox(companyId: string, id: string): Promise<boolean> {
    const r = await this.db.notificationOutbox.updateMany({ where: { id, companyId, status: "FAILED" }, data: { status: "PENDING", attempts: 0, nextAttemptAt: new Date(), lockedAt: null } });
    return r.count === 1;
  }

  // ------------------------------------------------------------ Entregas (dispatcher)
  async recuperarEntregasPresas(limite: Date): Promise<number> {
    const r = await this.db.notificationDelivery.updateMany({ where: { status: "PROCESSING", lockedAt: { lt: limite } }, data: { status: "PENDING", lockedAt: null, nextAttemptAt: new Date(), lastError: "worker interrompido; reenfileirada" } });
    return r.count;
  }

  /** UPDATE atómico: marca PROCESSING e incrementa `attempts`; FOR UPDATE SKIP LOCKED evita duplicados entre workers. */
  reivindicarEntregas(limite: number, canais: CanalNotificacao[]): Promise<ReivindicadaModelo[]> {
    if (limite <= 0 || canais.length === 0) return Promise.resolve([]);
    return this.cliente.$queryRaw<ReivindicadaModelo[]>`
      UPDATE "NotificationDelivery" SET status = 'PROCESSING', "lockedAt" = now(), attempts = attempts + 1, "updatedAt" = now()
      WHERE id IN (
        SELECT id FROM "NotificationDelivery"
        WHERE status = 'PENDING' AND channel::text = ANY(${canais}::text[]) AND "nextAttemptAt" <= now()
        ORDER BY "nextAttemptAt" LIMIT ${limite} FOR UPDATE SKIP LOCKED)
      RETURNING id, attempts`;
  }

  entregaCompleta(id: string): Promise<EntregaCompleta | null> {
    return this.db.notificationDelivery.findUnique({ where: { id }, include: { notification: true, recipient: true } });
  }

  contactoDoUtilizador(userId: string): Promise<{ email: string | null; phone: string | null; active: boolean } | null> {
    return this.db.user.findUnique({ where: { id: userId }, select: { email: true, phone: true, active: true } });
  }

  contarSmsEnviadosDesde(companyId: string, desde: Date): Promise<number> {
    return this.db.notificationDelivery.count({ where: { companyId, channel: "SMS", status: { in: ["SENT", "DELIVERED"] }, sentAt: { gte: desde } } });
  }

  async atualizarEntrega(id: string, data: Prisma.NotificationDeliveryUpdateInput): Promise<void> {
    await this.db.notificationDelivery.update({ where: { id }, data });
  }

  entregaPorMensagemExterna(canal: CanalNotificacao, providerMessageId: string) {
    return this.db.notificationDelivery.findFirst({ where: { channel: canal, providerMessageId } });
  }

  /** Atualização condicional ao estado atual (concorrência otimista). Devolve true se alterou 1 linha. */
  async atualizarEntregaSeEstado(id: string, estado: EstadoEntrega, data: Prisma.NotificationDeliveryUpdateManyMutationInput): Promise<boolean> {
    const r = await this.db.notificationDelivery.updateMany({ where: { id, status: estado }, data });
    return r.count === 1;
  }

  // ------------------------------------------------------------ Administração das entregas
  async listarEntregasAdmin(companyId: string, q: EntregasListaDto): Promise<{ itens: EntregaAdmin[]; total: number }> {
    const where: Prisma.NotificationDeliveryWhereInput = { companyId, ...(q.estado ? { status: q.estado } : {}), ...(q.canal ? { channel: q.canal } : {}), ...intervaloDatas(q.de, q.ate) };
    const [itens, total] = await Promise.all([
      this.db.notificationDelivery.findMany({ where, include: { notification: { select: { type: true, title: true, priority: true } } }, orderBy: { createdAt: "desc" }, ...skipTake(q) }),
      this.db.notificationDelivery.count({ where }),
    ]);
    return { itens, total };
  }

  entregaDaEmpresa(companyId: string, id: string) {
    return this.db.notificationDelivery.findFirst({ where: { id, companyId } });
  }

  async metricas(companyId: string) {
    const [porEstado, maisAntiga, pendentes, falhadas, maisAntigo] = await Promise.all([
      this.db.notificationDelivery.groupBy({ by: ["channel", "status"], where: { companyId }, _count: true }),
      this.db.notificationDelivery.findFirst({ where: { companyId, status: "PENDING", channel: { in: ["EMAIL", "SMS"] } }, orderBy: { nextAttemptAt: "asc" }, select: { nextAttemptAt: true } }),
      this.db.notificationOutbox.count({ where: { companyId, status: "PENDING" } }),
      this.db.notificationOutbox.count({ where: { companyId, status: "FAILED" } }),
      this.db.notificationOutbox.findFirst({ where: { companyId, status: "PENDING" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    ]);
    return { porEstado, maisAntiga: maisAntiga?.nextAttemptAt, pendentes, falhadas, maisAntigo: maisAntigo?.createdAt };
  }

  // ------------------------------------------------------------ Preferências
  preferenciasDoUtilizador(userId: string): Promise<NotificationPreference[]> {
    return this.db.notificationPreference.findMany({ where: { userId } });
  }

  preferenciasDeUtilizadores(userIds: string[]): Promise<NotificationPreference[]> {
    return this.db.notificationPreference.findMany({ where: { userId: { in: userIds } } });
  }

  async guardarPreferencia(userId: string, tipo: string, canal: CanalNotificacao, ativo: boolean, minPriority: PrioridadeNotificacao): Promise<void> {
    await this.db.notificationPreference.upsert({
      where: { userId_type_channel: { userId, type: tipo, channel: canal } },
      create: { userId, type: tipo, channel: canal, enabled: ativo, minPriority },
      update: { enabled: ativo, minPriority },
    });
  }

  // ------------------------------------------------------------ Escalonamento e resumo diário
  criticasSemLeitura(antes: Date, depois: Date): Promise<NotificacaoCritica[]> {
    return this.db.notification.findMany({ where: { priority: "CRITICAL", createdAt: { lt: antes, gt: depois } }, include: { recipients: { include: { deliveries: true } } } });
  }

  async jaEscalada(notificationId: string): Promise<boolean> {
    return !!(await this.db.notificationAuditLog.findFirst({ where: { notificationId, action: "escalada" }, select: { id: true } }));
  }

  administradoresComTelefone(companyId: string): Promise<{ id: string }[]> {
    return this.db.user.findMany({ where: { companyId, role: "administrador", active: true, phone: { not: null } }, select: { id: true } });
  }

  async garantirEntregaSms(d: { companyId: string; notificationId: string; userId: string }): Promise<void> {
    const rec = await this.db.notificationRecipient.upsert({ where: { notificationId_userId: { notificationId: d.notificationId, userId: d.userId } }, create: { notificationId: d.notificationId, userId: d.userId }, update: {} });
    await this.db.notificationDelivery.upsert({ where: { recipientId_channel: { recipientId: rec.id, channel: "SMS" } }, create: { companyId: d.companyId, notificationId: d.notificationId, recipientId: rec.id, channel: "SMS" }, update: {} });
  }

  async registarEscalada(companyId: string, notificationId: string, detalhe: string): Promise<void> {
    await this.db.notificationAuditLog.create({ data: { companyId, notificationId, action: "escalada", detail: detalhe } });
  }

  lojas(): Promise<{ id: string; companyId: string }[]> {
    return this.db.store.findMany({ select: { id: true, companyId: true } });
  }

  vendasDoPeriodo(storeId: string, inicio: Date, fim: Date) {
    return this.db.sale.aggregate({ where: { storeId, type: { in: ["FATURA", "FATURA_RECIBO"] }, status: { not: "ANULADA" }, issuedAt: { gte: inicio, lt: fim } }, _sum: { total: true }, _count: true });
  }

  despesasDoPeriodo(storeId: string, inicio: Date, fim: Date) {
    return this.db.expense.aggregate({ where: { storeId, date: { gte: inicio, lt: fim } }, _sum: { amount: true } });
  }
}
