import type { CanalNotificacao, NotificationPreference, PrioridadeNotificacao, PrismaClient } from "@prisma/client";
import { emTransacao } from "../../infrastructure/prisma";
import type { Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import { CATALOGO, type DefinicaoEvento } from "./notification.catalog";
import type { PreferenciasDto } from "./notification.dto";
import { NotificationRepository } from "./notification.repository";
import { prioridadeAtinge } from "./notification.types";

export interface DadosDestino {
  temEmail: boolean;
  temTelefone: boolean;
}

/**
 * Decide em que canais um utilizador recebe um evento. Função PURA (fácil de testar).
 * Regras, por ordem:
 *  1. Padrões: INTERNAL sempre; EMAIL a partir de HIGH; SMS só CRITICAL e só se o tipo tiver modelo SMS.
 *  2. Eventos "opt-in" só chegam a quem ativou o tipo explicitamente.
 *  3. Preferência específica (tipo+canal) vence a geral ("*"+canal). Preferência com prioridade mínima filtra.
 *  4. CRITICAL: o canal interno NÃO pode ser desativado (garante que o alerta fica registado).
 */
export function resolverCanais(def: DefinicaoEvento, prioridade: PrioridadeNotificacao, prefs: Pick<NotificationPreference, "type" | "channel" | "enabled" | "minPriority">[], destino: DadosDestino): CanalNotificacao[] {
  const pref = (canal: CanalNotificacao) => prefs.find((p) => p.type === def.tipo && p.channel === canal) ?? prefs.find((p) => p.type === "*" && p.channel === canal);
  const especifica = prefs.some((p) => p.type === def.tipo && p.enabled);
  if (def.optIn && !especifica) return [];

  const padrao: Record<CanalNotificacao, boolean> = {
    INTERNAL: true,
    EMAIL: prioridadeAtinge(prioridade, "HIGH") && destino.temEmail,
    SMS: prioridade === "CRITICAL" && !!def.sms && destino.temTelefone,
  };
  const canais: CanalNotificacao[] = [];
  for (const canal of ["INTERNAL", "EMAIL", "SMS"] as const) {
    const p = pref(canal);
    let ativo = padrao[canal];
    if (p) ativo = p.enabled && prioridadeAtinge(prioridade, p.minPriority) && (canal === "INTERNAL" || (canal === "EMAIL" ? destino.temEmail : destino.temTelefone) && (canal !== "SMS" || !!def.sms));
    if (canal === "INTERNAL" && prioridade === "CRITICAL") ativo = true;
    // Emails transacionais de conta/segurança: não dependem das preferências.
    if (canal === "EMAIL" && def.transacional && destino.temEmail) ativo = true;
    if (ativo) canais.push(canal);
  }
  return canais;
}

export { preferenciasSchema } from "./notification.dto";

export class NotificationPreferenceService {
  constructor(private readonly db: PrismaClient, private readonly repo = new NotificationRepository(db)) {}

  async listar(ctx: Contexto) {
    const linhas = await this.repo.preferenciasDoUtilizador(ctx.userId);
    return {
      preferencias: linhas.map((p) => ({ tipo: p.type, canal: p.channel, ativo: p.enabled, prioridadeMinima: p.minPriority })),
      tiposDisponiveis: Object.values(CATALOGO).map((d) => ({ tipo: d.tipo, categoria: d.categoria, prioridade: d.prioridade, optIn: !!d.optIn, temSms: !!d.sms })),
    };
  }

  /**
   * Regra de concorrência (documentada): "o último pedido que chega ao servidor ganha" por (tipo, canal).
   * Não usamos a hora do dispositivo. Cada PUT substitui apenas as combinações enviadas.
   */
  async definir(ctx: Contexto, d: PreferenciasDto) {
    await emTransacao(this.db, async (tx) => {
      const repoTx = this.repo.withTx(tx);
      for (const p of d.preferencias) {
        await repoTx.guardarPreferencia(ctx.userId, p.tipo, p.canal, p.ativo, p.prioridadeMinima);
      }
      await auditar(tx, ctx, { acao: "notificacoes.preferencias_alteradas", entidade: "NotificationPreference", entidadeId: ctx.userId, depois: { alteracoes: d.preferencias.length } });
    });
    return this.listar(ctx);
  }
}
