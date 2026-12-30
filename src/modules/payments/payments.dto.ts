import { z } from "zod";
import { money } from "../../shared/money";
import type { CobrancaModelo } from "./payments.model";

export const criarCobrancaSchema = z.object({ metodo: z.enum(["MULTICAIXA_QR", "MULTICAIXA_REFERENCIA"]), valor: z.string().regex(/^\d+(\.\d{1,2})?$/) });
export const webhookPagamentoSchema = z.object({ providerChargeId: z.string().min(5).max(100), estado: z.enum(["CONFIRMADO", "FALHADO"]) });

export type CriarCobrancaDto = z.infer<typeof criarCobrancaSchema>;
export type WebhookPagamentoDto = z.infer<typeof webhookPagamentoSchema>;

export interface CobrancaResposta {
  id: string;
  metodo: string;
  valor: string;
  estado: string;
  entidade: string | null;
  referencia: string | null;
  qr: string | null;
  origemGateway: string;
  expiraEm: string;
  confirmadoEm: string | null;
  usadaNaVenda: boolean;
}

export function cobrancaApi(c: CobrancaModelo): CobrancaResposta {
  return {
    id: c.id, metodo: c.method, valor: money(c.amount), estado: c.status, entidade: c.entity, referencia: c.reference, qr: c.qrPayload,
    origemGateway: c.gatewayOrigin, expiraEm: c.expiresAt.toISOString(), confirmadoEm: c.confirmedAt?.toISOString() ?? null, usadaNaVenda: c.consumedSaleId !== null,
  };
}
