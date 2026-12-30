import type { PrismaClient } from "@prisma/client";
import { D, money, qty, r2 } from "../../shared/money";
import type { Contexto } from "../../shared/types";
import type { MaisVendidoResposta, PeriodoDto, ResumoResposta, StockBaixoResposta, VendasDiaResposta } from "./reports.dto";
import { ReportsRepository } from "./reports.repository";

export { periodoSchema } from "./reports.dto";

// Todos os relatórios filtram por empresa E loja do utilizador autenticado.
// Documentos anulados nunca contam como venda (as notas de crédito resultam dessas anulações).
export class ReportsService {
  constructor(db: PrismaClient, private readonly repo: ReportsRepository = new ReportsRepository(db)) {}

  async resumo(ctx: Contexto, p: PeriodoDto): Promise<ResumoResposta> {
    const de = new Date(p.de);
    const ate = new Date(p.ate);
    const [vendas, porMetodo, troco, despesas, compras, margem] = await Promise.all([
      this.repo.vendas(ctx.companyId, ctx.storeId, de, ate),
      this.repo.totaisPorMetodo(ctx.companyId, ctx.storeId, de, ate),
      this.repo.trocoDevolvido(ctx.companyId, ctx.storeId, de, ate),
      this.repo.totalDespesas(ctx.companyId, ctx.storeId, de, ate),
      this.repo.totalComprasRecebidas(ctx.companyId, ctx.storeId, de, ate),
      this.repo.margemBruta(ctx.companyId, ctx.storeId, de, ate),
    ]);
    return {
      periodo: { de: p.de, ate: p.ate },
      documentos: vendas.documentos,
      totalVendido: money(vendas.total ?? 0),
      imposto: money(vendas.imposto ?? 0),
      descontos: money(vendas.descontos ?? 0),
      // Margem BRUTA estimada (receita sem imposto − custo registado). NÃO é lucro líquido.
      margemBrutaEstimada: money(r2(D(margem.receita).minus(D(margem.custo)))),
      // O pagamento em dinheiro guarda o valor entregue; o troco devolvido sai do total em dinheiro.
      porMetodoPagamento: porMetodo.map((m) => ({ metodo: m.metodo, total: money(m.metodo === "DINHEIRO" ? D(m.total).minus(D(troco)) : D(m.total)) })),
      despesas: money(despesas ?? 0),
      comprasRecebidas: money(compras ?? 0),
    };
  }

  async maisVendidos(ctx: Contexto, p: PeriodoDto, limite = 10): Promise<MaisVendidoResposta[]> {
    const l = await this.repo.maisVendidos(ctx.companyId, ctx.storeId, new Date(p.de), new Date(p.ate), limite);
    return l.map((x) => ({ produtoId: x.productId, nome: x.name, quantidade: qty(x.qtd), total: money(x.total) }));
  }

  async vendasPorDia(ctx: Contexto, p: PeriodoDto): Promise<VendasDiaResposta[]> {
    const l = await this.repo.vendasPorDia(ctx.companyId, ctx.storeId, new Date(p.de), new Date(p.ate));
    return l.map((x) => ({ dia: x.dia, total: money(x.total), documentos: Number(x.n) }));
  }

  async stockBaixo(ctx: Contexto): Promise<StockBaixoResposta[]> {
    const l = await this.repo.stockBaixo(ctx.companyId, ctx.storeId);
    return l.map((x) => ({ produtoId: x.id, nome: x.name, codigo: x.code, stock: qty(x.q ?? 0), stockMinimo: qty(x.minimo), esgotado: D(x.q ?? 0).lte(0) }));
  }
}
