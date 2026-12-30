import type { Prisma, TipoMovStock } from "@prisma/client";
import type { Db, Tx } from "../../infrastructure/prisma";
import { skipTake } from "../../shared/pagination";
import type { MovimentoStockModelo, NivelStockCompleto } from "./stock.model";

/** Acesso a dados de stock (consultas). A escrita atómica dos saldos está em `stock.core.ts` (aplicarMovimento). */
export class StockRepository {
  constructor(private readonly db: Db) {}

  withTx(tx: Tx): StockRepository {
    return new StockRepository(tx);
  }

  async lojaPermiteStockNegativo(storeId: string): Promise<boolean> {
    return (await this.db.store.findUniqueOrThrow({ where: { id: storeId }, select: { allowNegativeStock: true } })).allowNegativeStock;
  }

  async produtoExiste(companyId: string, id: string): Promise<boolean> {
    return (await this.db.product.findFirst({ where: { id, companyId }, select: { id: true } })) !== null;
  }

  nivel(storeId: string, productId: string): Promise<NivelStockCompleto | null> {
    return this.db.stockLevel.findUnique({ where: { storeId_productId: { storeId, productId } } });
  }

  async listarMovimentos(companyId: string, storeId: string, f: { produtoId?: string; tipo?: TipoMovStock }, pag: { pagina: number; limite: number }): Promise<{ itens: MovimentoStockModelo[]; total: number }> {
    const where: Prisma.StockMovementWhereInput = { companyId, storeId, ...(f.produtoId ? { productId: f.produtoId } : {}), ...(f.tipo ? { type: f.tipo } : {}) };
    const [itens, total] = await Promise.all([this.db.stockMovement.findMany({ where, orderBy: { occurredAt: "desc" }, ...skipTake(pag) }), this.db.stockMovement.count({ where })]);
    return { itens, total };
  }
}
