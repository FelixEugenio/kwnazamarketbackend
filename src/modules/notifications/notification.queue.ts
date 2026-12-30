import type { PrismaClient } from "@prisma/client";
import { env } from "../../config/env";
import { emTransacao } from "../../infrastructure/prisma";
import { capturarErro } from "../../infrastructure/sentry";
import type { Logger } from "../../shared/logger";
import type { LinhaOutbox } from "./notification.model";
import { NotificationRepository } from "./notification.repository";
import { CATALOGO } from "./notification.catalog";
import type { NotificationService } from "./notification.service";
import { atingiuLimite, calcularBackoff } from "./notification.types";

/**
 * Outbox transacional em PostgreSQL (tabela NotificationOutbox): o evento nasce na MESMA transação da
 * venda/stock, sem perdas. Converte eventos em notificações + entregas. O ENVIO dos emails é feito depois,
 * em background, pela fila BullMQ/Redis (ver infrastructure/emailQueue.ts e NotificationDispatcher).
 */
export class NotificationQueueService {
  constructor(private readonly db: PrismaClient, private readonly notificacoes: NotificationService, private readonly log: Logger, private readonly repo = new NotificationRepository(db)) {}

  async recuperarPresas(): Promise<number> {
    const limite = new Date(Date.now() - env().NOTIFICATION_LOCK_TIMEOUT_MS);
    return this.repo.recuperarOutboxPresa(limite);
  }

  async processarLote(limite = 50): Promise<number> {
    await this.recuperarPresas();
    // Reivindicação atómica com SKIP LOCKED: vários workers podem correr sem duplicar eventos.
    const linhas = await this.repo.reivindicarOutbox(limite);
    for (const ev of linhas) await this.processar(ev);
    return linhas.length;
  }

  private async processar(ev: LinhaOutbox): Promise<void> {
    if (!CATALOGO[ev.kind]) {
      // Tipo desconhecido não melhora com repetições: falha definitiva, visível nas métricas.
      await this.repo.falharOutbox(ev.id, "tipo de evento sem definição");
      return;
    }
    try {
      // Notificação + destinatários + entregas + marcação DONE: tudo ou nada.
      await emTransacao(this.db, async (tx) => {
        await this.notificacoes.criarDeEvento(tx, { id: ev.id, companyId: ev.companyId, kind: ev.kind, payload: ev.payload as never }, ev.dedupeKey);
        await this.repo.withTx(tx).concluirOutbox(ev.id);
      });
    } catch (e) {
      const terminal = atingiuLimite(ev.attempts, env().NOTIFICATION_MAX_ATTEMPTS);
      const msg = e instanceof Error ? e.message.slice(0, 200) : "erro";
      this.log.error({ err: e, outboxId: ev.id, tentativa: ev.attempts }, "falha ao processar evento da outbox");
      capturarErro(e, { companyId: ev.companyId });
      if (terminal) await this.repo.falharOutbox(ev.id, msg);
      else await this.repo.reagendarOutbox(ev.id, msg, new Date(Date.now() + calcularBackoff(ev.attempts)));
    }
  }

  /** Reprocessamento administrativo de um evento FAILED. */
  async reprocessar(companyId: string, id: string): Promise<boolean> {
    return this.repo.reprocessarOutbox(companyId, id);
  }
}
