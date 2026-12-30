import type { CanalNotificacao, PrismaClient } from "@prisma/client";
import { montarEmail } from "./email/email.design";
import { definicaoDoEvento } from "./notification.catalog";
import { renderizar } from "./notification.types";

export interface ConteudoRenderizado {
  titulo: string;
  corpo: string;
  html?: string;
  texto?: string;
}

export type Variaveis = Record<string, string | number>;

/** Converte o payload do evento em variáveis simples (só texto/número; nada de objetos aninhados). */
export function variaveisDoPayload(payload: Record<string, unknown>): Variaveis {
  const v: Variaveis = {};
  for (const [k, val] of Object.entries(payload)) if (typeof val === "string" || typeof val === "number") v[k] = val;
  return v;
}

export class NotificationTemplateService {
  constructor(private readonly db: PrismaClient) {}

  /** Procura primeiro um modelo da empresa, depois o global em BD e por fim o modelo por omissão do catálogo. */
  async renderizar(companyId: string, tipo: string, canal: CanalNotificacao, vars: Variaveis, locale = "pt-AO"): Promise<ConteudoRenderizado> {
    const def = definicaoDoEvento(tipo);
    if (!def) throw new Error(`Tipo de notificação desconhecido: ${tipo}`);
    const candidatos = await this.db.notificationTemplate.findMany({ where: { companyId: { in: [companyId, "global"] }, type: tipo, channel: canal, locale } });
    // O modelo da empresa vence o global; sem nenhum, usa-se o do catálogo.
    const modelo = candidatos.find((c) => c.companyId === companyId) ?? candidatos.find((c) => c.companyId === "global") ?? null;
    const assuntoModelo = modelo?.subject || def.titulo;
    const corpoModelo = modelo?.body || (canal === "SMS" ? def.sms ?? def.corpo : def.corpo);
    const titulo = renderizar(assuntoModelo, vars);
    const corpo = renderizar(corpoModelo, vars);
    if (canal === "EMAIL") {
      const email = montarEmail({ tipo, titulo, corpo, vars, rota: def.rota });
      return { titulo, corpo, html: email.html, texto: email.texto };
    }
    return { titulo, corpo };
  }
}
