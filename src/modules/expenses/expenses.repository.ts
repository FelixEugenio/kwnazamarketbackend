import type { Prisma } from "@prisma/client";
import type { Db, Tx } from "../../infrastructure/prisma";
import { skipTake } from "../../shared/pagination";
import type { DespesaModelo, NovaDespesaModelo } from "./expenses.model";

/** Acesso a dados das despesas. */
export class ExpensesRepository {
  constructor(private readonly db: Db) {}

  withTx(tx: Tx): ExpensesRepository {
    return new ExpensesRepository(tx);
  }

  /** Para a idempotência da sincronização offline: a mesma operação nunca gera duas despesas. */
  obterPorOperacaoSync(companyId: string, syncOpId: string): Promise<DespesaModelo | null> {
    return this.db.expense.findUnique({ where: { companyId_syncOpId: { companyId, syncOpId } } });
  }

  criar(d: NovaDespesaModelo): Promise<DespesaModelo> {
    return this.db.expense.create({ data: d });
  }

  async listar(companyId: string, storeId: string, intervalo: { de?: string; ate?: string }, pag: { pagina: number; limite: number }): Promise<{ itens: DespesaModelo[]; total: number }> {
    const where: Prisma.ExpenseWhereInput = {
      companyId,
      storeId,
      ...(intervalo.de || intervalo.ate ? { date: { ...(intervalo.de ? { gte: new Date(intervalo.de) } : {}), ...(intervalo.ate ? { lte: new Date(intervalo.ate) } : {}) } } : {}),
    };
    const [itens, total] = await Promise.all([this.db.expense.findMany({ where, orderBy: { date: "desc" }, ...skipTake(pag) }), this.db.expense.count({ where })]);
    return { itens, total };
  }
}
