import type { Prisma, Sale, TipoDocumento } from "@prisma/client";
import type { Db, Tx } from "../../infrastructure/prisma";
import { skipTake } from "../../shared/pagination";
import type { CobrancaModelo } from "../payments/payments.model";
import { INCLUIR_VENDA, type LojaModelo, type NovaVendaModelo, type ProdutoParaVenda, type VendaCompleta, type VendaComLinhas } from "./sales.model";

/** Acesso a dados de vendas/documentos. Todas as consultas filtram por empresa (e loja quando aplicável). */
export class SalesRepository {
  constructor(private readonly db: Db) {}

  withTx(tx: Tx): SalesRepository {
    return new SalesRepository(tx);
  }

  // ---------------------------------------------------------------- Leitura
  obterPorChave(companyId: string, idempotencyKey: string): Promise<VendaCompleta | null> {
    return this.db.sale.findUnique({ where: { companyId_idempotencyKey: { companyId, idempotencyKey } }, include: INCLUIR_VENDA });
  }

  obterCompletaOuFalhar(id: string): Promise<VendaCompleta> {
    return this.db.sale.findUniqueOrThrow({ where: { id }, include: INCLUIR_VENDA });
  }

  obter(companyId: string, id: string): Promise<VendaCompleta | null> {
    return this.db.sale.findFirst({ where: { id, companyId }, include: INCLUIR_VENDA });
  }

  obterDaLoja(companyId: string, storeId: string, id: string): Promise<Sale | null> {
    return this.db.sale.findFirst({ where: { id, companyId, storeId } });
  }

  obterDaLojaComLinhas(companyId: string, storeId: string, id: string): Promise<VendaComLinhas | null> {
    return this.db.sale.findFirst({ where: { id, companyId, storeId }, include: { lines: true } });
  }

  obterLoja(storeId: string): Promise<LojaModelo> {
    return this.db.store.findUniqueOrThrow({ where: { id: storeId } });
  }

  async clienteExiste(companyId: string, id: string): Promise<boolean> {
    return (await this.db.customer.findFirst({ where: { id, companyId }, select: { id: true } })) !== null;
  }

  /** Preços, custos e taxas vêm SEMPRE da base de dados; o cliente só indica produto e quantidade. */
  produtosParaVenda(companyId: string, ids: string[]): Promise<ProdutoParaVenda[]> {
    return this.db.product.findMany({ where: { id: { in: ids }, companyId }, include: { taxRate: true } });
  }

  async saldoLoja(storeId: string, productId: string) {
    return (await this.db.stockLevel.findUnique({ where: { storeId_productId: { storeId, productId } } }))?.qtyStore ?? null;
  }

  obterCobranca(companyId: string, id: string): Promise<CobrancaModelo | null> {
    return this.db.paymentCharge.findFirst({ where: { id, companyId } });
  }

  async notaCreditoDe(originalId: string): Promise<{ id: string } | null> {
    return this.db.sale.findFirst({ where: { referenceSaleId: originalId, type: "NOTA_CREDITO" }, select: { id: true } });
  }

  async idsRecibosAtivos(faturaId: string): Promise<string[]> {
    return (await this.db.sale.findMany({ where: { referenceSaleId: faturaId, type: "RECIBO", status: { not: "ANULADA" } }, select: { id: true } })).map((r) => r.id);
  }

  async totalRecebidoPorRecibos(faturaId: string) {
    return (await this.db.sale.aggregate({ where: { referenceSaleId: faturaId, type: "RECIBO", status: { not: "ANULADA" } }, _sum: { total: true } }))._sum.total;
  }

  /** Numerário (DINHEIRO) recebido nas vendas/recibos indicados, a devolver numa anulação. */
  async numerarioRecebido(saleIds: string[]) {
    return (await this.db.cashMovement.aggregate({ where: { saleId: { in: saleIds }, method: "DINHEIRO", type: { in: ["VENDA", "RECEBIMENTO"] } }, _sum: { amount: true } }))._sum.amount;
  }

  async listar(companyId: string, storeId: string, f: { tipo?: TipoDocumento; estado?: "PAGA" | "PENDENTE" | "ANULADA"; clienteId?: string; de?: Date; ate?: Date; q?: string }, pag: { pagina: number; limite: number }): Promise<{ itens: VendaCompleta[]; total: number }> {
    const where: Prisma.SaleWhereInput = {
      companyId, storeId,
      ...(f.tipo ? { type: f.tipo } : {}), ...(f.estado ? { status: f.estado } : {}), ...(f.clienteId ? { customerId: f.clienteId } : {}),
      ...(f.de || f.ate ? { issuedAt: { ...(f.de ? { gte: f.de } : {}), ...(f.ate ? { lte: f.ate } : {}) } } : {}),
      ...(f.q ? { number: { contains: f.q, mode: "insensitive" } } : {}),
    };
    const [itens, total] = await Promise.all([this.db.sale.findMany({ where, include: INCLUIR_VENDA, orderBy: { issuedAt: "desc" }, ...skipTake(pag) }), this.db.sale.count({ where })]);
    return { itens, total };
  }

  // ---------------------------------------------------------------- Escrita
  async criar(d: NovaVendaModelo): Promise<void> {
    await this.db.sale.create({ data: d });
  }

  /** Associa a cobrança ao documento; devolve false se alguém a consumiu entretanto (corrida entre dois pedidos). */
  async consumirCobranca(chargeId: string, saleId: string): Promise<boolean> {
    const r = await this.db.paymentCharge.updateMany({ where: { id: chargeId, consumedSaleId: null }, data: { consumedSaleId: saleId } });
    return r.count === 1;
  }

  async marcarPaga(id: string): Promise<void> {
    await this.db.sale.update({ where: { id }, data: { status: "PAGA" } });
  }

  /** Reivindicação atómica: só um pedido consegue passar de "não anulada" para ANULADA. */
  async anularSeNaoAnulada(id: string, motivo: string): Promise<boolean> {
    const r = await this.db.sale.updateMany({ where: { id, status: { not: "ANULADA" } }, data: { status: "ANULADA", reason: motivo } });
    return r.count === 1;
  }

  async anularVarias(ids: string[], motivo: string): Promise<void> {
    await this.db.sale.updateMany({ where: { id: { in: ids } }, data: { status: "ANULADA", reason: motivo } });
  }
}
