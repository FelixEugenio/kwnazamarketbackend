import type { Prisma } from "@prisma/client";
import type { Db, Tx } from "../../infrastructure/prisma";
import { skipTake } from "../../shared/pagination";
import type { CompraModelo, DadosCompraModelo, TaxaCompraModelo } from "./purchases.model";

/** Acesso a dados das compras. Consultas sempre filtradas por empresa e loja. */
export class PurchasesRepository {
  constructor(private readonly db: Db) {}

  withTx(tx: Tx): PurchasesRepository {
    return new PurchasesRepository(tx);
  }

  async fornecedorExiste(companyId: string, id: string): Promise<boolean> {
    return (await this.db.supplier.findFirst({ where: { id, companyId }, select: { id: true } })) !== null;
  }

  obterTaxa(companyId: string, id: string): Promise<TaxaCompraModelo | null> {
    return this.db.taxRate.findFirst({ where: { id, companyId } });
  }

  contarProdutos(companyId: string, ids: string[]): Promise<number> {
    return this.db.product.count({ where: { id: { in: ids }, companyId } });
  }

  async prefixoDocumentos(storeId: string): Promise<string> {
    return (await this.db.store.findUniqueOrThrow({ where: { id: storeId }, select: { documentPrefix: true } })).documentPrefix;
  }

  criar(companyId: string, storeId: string, numero: string, d: DadosCompraModelo): Promise<CompraModelo> {
    const { lines, ...resto } = d;
    return this.db.purchase.create({ data: { companyId, storeId, number: numero, ...resto, lines: { create: lines } }, include: { lines: true } });
  }

  obter(companyId: string, storeId: string, id: string): Promise<CompraModelo | null> {
    return this.db.purchase.findFirst({ where: { id, companyId, storeId }, include: { lines: true } });
  }

  obterOuFalhar(id: string): Promise<CompraModelo> {
    return this.db.purchase.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  }

  /** Substitui os dados e as linhas de uma compra ainda não recebida. */
  async substituir(id: string, d: DadosCompraModelo): Promise<CompraModelo> {
    const { lines, ...resto } = d;
    await this.db.purchaseLine.deleteMany({ where: { purchaseId: id } });
    return this.db.purchase.update({ where: { id }, data: { ...resto, lines: { create: lines } }, include: { lines: true } });
  }

  /** Reivindicação atómica da receção: devolve true só uma vez (impede entrada dupla no stock). */
  async reivindicarRececao(id: string): Promise<boolean> {
    const r = await this.db.purchase.updateMany({ where: { id, stockUpdated: false, status: { not: "RECEBIDA" } }, data: { status: "RECEBIDA", stockUpdated: true } });
    return r.count === 1;
  }

  /** O custo do produto passa a ser o da última compra recebida (incrementa a versão para a sincronização). */
  async atualizarCustoProduto(productId: string, custo: Prisma.Decimal | string): Promise<void> {
    await this.db.product.update({ where: { id: productId }, data: { cost: custo, version: { increment: 1 } } });
  }

  async listar(companyId: string, storeId: string, estado: CompraModelo["status"] | undefined, pag: { pagina: number; limite: number }): Promise<{ itens: CompraModelo[]; total: number }> {
    const where: Prisma.PurchaseWhereInput = { companyId, storeId, ...(estado ? { status: estado } : {}) };
    const [itens, total] = await Promise.all([this.db.purchase.findMany({ where, include: { lines: true }, orderBy: { date: "desc" }, ...skipTake(pag) }), this.db.purchase.count({ where })]);
    return { itens, total };
  }
}
