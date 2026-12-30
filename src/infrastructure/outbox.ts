import type { Tx } from "./prisma";

// Outbox transacional: gravado na mesma transação do facto de negócio.
// O worker (workers/outbox.worker.ts) transforma-o depois em notificações.
export interface EventoDominio {
  companyId: string;
  tipo: string; // stock.low | cash.difference | sale.voided | payment.failed | ...
  payload: Record<string, unknown>;
  /** Evita notificações repetidas para o mesmo facto (ex.: stock.low:produto:dia). */
  dedupeKey?: string;
}

export async function publicarEvento(tx: Tx, e: EventoDominio): Promise<void> {
  if (e.dedupeKey) {
    const existe = await tx.notificationOutbox.findFirst({ where: { companyId: e.companyId, dedupeKey: e.dedupeKey }, select: { id: true } });
    if (existe) return;
  }
  await tx.notificationOutbox.create({
    data: { companyId: e.companyId, kind: e.tipo, payload: e.payload as never, dedupeKey: e.dedupeKey ?? null },
  });
}
