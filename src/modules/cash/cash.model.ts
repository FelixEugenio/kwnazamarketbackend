import type { CashMovement, CashSession, MetodoPagamento, TipoMovCaixa } from "@prisma/client";
import type { DecimalLike } from "../../shared/money";

export type SessaoCaixaModelo = CashSession;
export type MovimentoCaixaModelo = CashMovement;

/** Movimento a registar (valor assinado: entradas positivas, saídas negativas). */
export interface NovoMovCaixa {
  companyId: string;
  storeId: string;
  sessionId: string;
  type: TipoMovCaixa;
  method: MetodoPagamento;
  amount: DecimalLike;
  description: string;
  userId: string;
  saleId?: string;
  expenseId?: string;
}
