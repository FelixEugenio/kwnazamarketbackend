import type { Expense, MetodoPagamento } from "@prisma/client";

export type DespesaModelo = Expense;

export interface NovaDespesaModelo {
  companyId: string;
  storeId: string;
  description: string;
  category: string;
  amount: string;
  date: Date;
  method: MetodoPagamento;
  notes: string;
  paidFromCash: boolean;
  userId: string;
  deviceId: string | null;
  syncOpId: string | null;
}
