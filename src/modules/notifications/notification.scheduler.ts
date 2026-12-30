import type { PrismaClient } from "@prisma/client";
import { env } from "../../config/env";
import { publicarEvento } from "../../infrastructure/outbox";
import { emTransacao } from "../../infrastructure/prisma";
import { money } from "../../shared/money";
import type { Logger } from "../../shared/logger";
import { definicaoDoEvento } from "./notification.catalog";
import { resolverCanais } from "./notification.preferences";
import { NotificationRepository } from "./notification.repository";

/** Hora atual em Luanda (UTC+1, sem horário de verão). */
export function horaEmLuanda(agora = new Date()): { data: string; hora: number } {
  const l = new Date(agora.getTime() + 3_600_000);
  return { data: l.toISOString().slice(0, 10), hora: l.getUTCHours() };
}

export class NotificationScheduler {
  constructor(private readonly db: PrismaClient, private readonly log: Logger, private readonly repo = new NotificationRepository(db)) {}

  /**
   * Escalonamento de notificações CRÍTICAS: se nenhum destinatário a leu passados N minutos,
   * os administradores recebem também SMS (se o tipo tiver modelo SMS, o utilizador tiver telefone e
   * não tenha desativado SMS explicitamente). Só escala uma vez por notificação.
   */
  async escalarCriticas(): Promise<number> {
    const antes = new Date(Date.now() - env().CRITICAL_ESCALATION_MINUTES * 60_000);
    const criticas = await this.repo.criticasSemLeitura(antes, new Date(Date.now() - 24 * 3_600_000));
    let escaladas = 0;
    for (const n of criticas) {
      const def = definicaoDoEvento(n.type);
      if (!def?.sms || n.recipients.some((r) => r.readAt)) continue;
      if (await this.repo.jaEscalada(n.id)) continue;
      const admins = await this.repo.administradoresComTelefone(n.companyId);
      await emTransacao(this.db, async (tx) => {
        const r = this.repo.withTx(tx);
        for (const a of admins) {
          const prefs = await r.preferenciasDoUtilizador(a.id);
          if (!resolverCanais({ ...def, optIn: false }, "CRITICAL", prefs, { temEmail: false, temTelefone: true }).includes("SMS")) continue;
          await r.garantirEntregaSms({ companyId: n.companyId, notificationId: n.id, userId: a.id });
        }
        await r.registarEscalada(n.companyId, n.id, `sem leitura em ${env().CRITICAL_ESCALATION_MINUTES} min`);
      });
      escaladas++;
    }
    return escaladas;
  }

  /** Resumo diário por loja, gerado uma vez por dia (dedupeKey) depois da hora configurada. */
  async resumoDiario(): Promise<number> {
    const { data, hora } = horaEmLuanda();
    if (hora < env().DAILY_SUMMARY_HOUR) return 0;
    const inicio = new Date(new Date(`${data}T00:00:00.000Z`).getTime() - 3_600_000); // 00:00 de Luanda em UTC
    const fim = new Date(inicio.getTime() + 86_400_000);
    const lojas = await this.repo.lojas();
    let n = 0;
    for (const l of lojas) {
      const [v, d] = await Promise.all([this.repo.vendasDoPeriodo(l.id, inicio, fim), this.repo.despesasDoPeriodo(l.id, new Date(`${data}T00:00:00.000Z`), new Date(fim.getTime() + 3_600_000))]);
      await emTransacao(this.db, (tx) => publicarEvento(tx, { companyId: l.companyId, tipo: "daily.summary", payload: { storeId: l.id, data, vendas: v._count, total: money(v._sum.total ?? 0), despesas: money(d._sum.amount ?? 0) }, dedupeKey: `daily.summary:${l.id}:${data}` }));
      n++;
    }
    this.log.info({ lojas: n, data }, "resumos diários publicados");
    return n;
  }
}
