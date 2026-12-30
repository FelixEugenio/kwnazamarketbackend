import type { MetodoPagamento, PaymentCharge } from "@prisma/client";

export type CobrancaModelo = PaymentCharge;

export interface NovaCobrancaModelo {
  companyId: string;
  storeId: string;
  userId: string;
  method: MetodoPagamento;
  amount: string;
  entity: string | null;
  reference: string | null;
  qrPayload: string | null;
  gatewayOrigin: string;
  providerChargeId: string | null;
  expiresAt: Date;
}
