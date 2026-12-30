import type { Db } from "../../infrastructure/prisma";

/** Trilho de auditoria PRÓPRIO das notificações (criação, envios, falhas, reprocessamentos). */
export class NotificationAuditService {
  async registar(db: Db, e: { companyId: string; notificationId?: string | null; deliveryId?: string | null; acao: string; actorUserId?: string | null; detalhe?: string }): Promise<void> {
    await db.notificationAuditLog.create({
      data: { companyId: e.companyId, notificationId: e.notificationId ?? null, deliveryId: e.deliveryId ?? null, action: e.acao, actorUserId: e.actorUserId ?? null, detail: e.detalhe?.slice(0, 300) },
    });
  }
}
