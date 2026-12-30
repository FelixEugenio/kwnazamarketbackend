import type { Db } from "../../infrastructure/prisma";
import type { AgregadoVendas, LinhaMaisVendido, LinhaStockBaixo, LinhaVendasDia, MargemBruta, TotalPorMetodo } from "./reports.model";

/**
 * Consultas de leitura para relatórios (agregações e SQL direto).
 * Todas filtram por empresa E loja; documentos anulados nunca contam como venda.
 */
export class ReportsRepository {
  constructor(private readonly db: Db) {}

  async vendas(companyId: string, storeId: string, de: Date, ate: Date): Promise<AgregadoVendas> {
    const r = await this.db.sale.aggregate({
      where: { companyId, storeId, issuedAt: { gte: de, lte: ate }, type: { in: ["FATURA", "FATURA_RECIBO"] }, status: { not: "ANULADA" } },
      _sum: { total: true, tax: true, discount: true },
      _count: true,
    });
    return { documentos: r._count, total: r._sum.total, imposto: r._sum.tax, descontos: r._sum.discount };
  }

  async totaisPorMetodo(companyId: string, storeId: string, de: Date, ate: Date): Promise<TotalPorMetodo[]> {
    const l = await this.db.payment.groupBy({
      by: ["method"],
      where: { companyId, status: { in: ["CONFIRMADO", "REGISTADO"] }, sale: { storeId, issuedAt: { gte: de, lte: ate }, status: { not: "ANULADA" } } },
      _sum: { amount: true },
    });
    return l.map((m) => ({ metodo: m.method, total: m._sum.amount }));
  }

  async trocoDevolvido(companyId: string, storeId: string, de: Date, ate: Date) {
    const r = await this.db.sale.aggregate({ where: { companyId, storeId, issuedAt: { gte: de, lte: ate }, type: "FATURA_RECIBO", status: { not: "ANULADA" } }, _sum: { change: true } });
    return r._sum.change;
  }

  async totalDespesas(companyId: string, storeId: string, de: Date, ate: Date) {
    return (await this.db.expense.aggregate({ where: { companyId, storeId, date: { gte: de, lte: ate } }, _sum: { amount: true } }))._sum.amount;
  }

  async totalComprasRecebidas(companyId: string, storeId: string, de: Date, ate: Date) {
    return (await this.db.purchase.aggregate({ where: { companyId, storeId, status: "RECEBIDA", date: { gte: de, lte: ate } }, _sum: { total: true } }))._sum.total;
  }

  async margemBruta(companyId: string, storeId: string, de: Date, ate: Date): Promise<MargemBruta> {
    const r = await this.db.$queryRaw<MargemBruta[]>`
      SELECT SUM((l."unitPrice" * l."qty" - l."discount") / (1 + l."taxPct" / 100))::text AS receita, SUM(l."unitCost" * l."qty")::text AS custo
      FROM "SaleLine" l JOIN "Sale" s ON s."id" = l."saleId"
      WHERE s."companyId" = ${companyId}::uuid AND s."storeId" = ${storeId}::uuid AND s."status" <> 'ANULADA'
        AND s."type" IN ('FATURA','FATURA_RECIBO') AND s."issuedAt" BETWEEN ${de} AND ${ate}`;
    return r[0] ?? { receita: null, custo: null };
  }

  maisVendidos(companyId: string, storeId: string, de: Date, ate: Date, limite: number): Promise<LinhaMaisVendido[]> {
    return this.db.$queryRaw<LinhaMaisVendido[]>`
      SELECT l."productId", MAX(l."name") AS name, SUM(l."qty")::text AS qtd, SUM(l."unitPrice" * l."qty" - l."discount")::text AS total
      FROM "SaleLine" l JOIN "Sale" s ON s."id" = l."saleId"
      WHERE s."companyId" = ${companyId}::uuid AND s."storeId" = ${storeId}::uuid AND s."status" <> 'ANULADA'
        AND s."type" IN ('FATURA','FATURA_RECIBO') AND s."issuedAt" BETWEEN ${de} AND ${ate}
      GROUP BY l."productId" ORDER BY SUM(l."unitPrice" * l."qty" - l."discount") DESC LIMIT ${limite}`;
  }

  vendasPorDia(companyId: string, storeId: string, de: Date, ate: Date): Promise<LinhaVendasDia[]> {
    return this.db.$queryRaw<LinhaVendasDia[]>`
      SELECT to_char(("issuedAt" AT TIME ZONE 'Africa/Luanda')::date, 'YYYY-MM-DD') AS dia, SUM("total")::text AS total, COUNT(*) AS n
      FROM "Sale" WHERE "companyId" = ${companyId}::uuid AND "storeId" = ${storeId}::uuid AND "status" <> 'ANULADA'
        AND "type" IN ('FATURA','FATURA_RECIBO') AND "issuedAt" BETWEEN ${de} AND ${ate}
      GROUP BY 1 ORDER BY 1`;
  }

  stockBaixo(companyId: string, storeId: string): Promise<LinhaStockBaixo[]> {
    return this.db.$queryRaw<LinhaStockBaixo[]>`
      SELECT p."id", p."name", p."code", sl."qtyStore"::text AS q, p."minStock"::text AS minimo
      FROM "Product" p LEFT JOIN "StockLevel" sl ON sl."productId" = p."id" AND sl."storeId" = ${storeId}::uuid
      WHERE p."companyId" = ${companyId}::uuid AND p."active" = true AND COALESCE(sl."qtyStore", 0) <= p."minStock"
      ORDER BY COALESCE(sl."qtyStore", 0) ASC LIMIT 200`;
  }
}
