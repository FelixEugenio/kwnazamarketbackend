import type { LocalStock, PrismaClient, TipoMovStock } from "@prisma/client";
import { BadRequestException, BusinessRuleException, NotFoundException } from "../../exceptions";
import { emTransacao } from "../../infrastructure/prisma";
import { D, qty, r3 } from "../../shared/money";
import { paginado } from "../../shared/pagination";
import type { Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import { movimentoStockApi, type InventarioDto, type ListarMovimentosDto, type MovimentoStockDto, type SaldoResposta, type TransferenciaStockDto } from "./stock.dto";
import { aplicarMovimento } from "./stock.core";
import { StockRepository } from "./stock.repository";

const TIPOS_MANUAIS: TipoMovStock[] = ["ENTRADA", "SAIDA", "AJUSTE", "PERDA", "DEVOLUCAO"];
// Sentido de cada tipo manual: entrada soma, saída/perda subtrai; ajuste vem já assinado.
const SENTIDO: Record<string, 1 | -1 | 0> = { ENTRADA: 1, DEVOLUCAO: 1, SAIDA: -1, PERDA: -1, AJUSTE: 0 };

export class StockService {
  constructor(private readonly db: PrismaClient, private readonly repo: StockRepository = new StockRepository(db)) {}

  permitirNegativo(storeId: string): Promise<boolean> {
    return this.repo.lojaPermiteStockNegativo(storeId);
  }

  async movimentar(ctx: Contexto, d: MovimentoStockDto): Promise<SaldoResposta> {
    if (!TIPOS_MANUAIS.includes(d.tipo)) throw new BusinessRuleException("Tipo de movimento não permitido por esta via.");
    const q = r3(d.quantidade);
    const sentido = SENTIDO[d.tipo]!;
    // Para tipos com sentido fixo a quantidade tem de ser positiva; o ajuste vem assinado.
    if (sentido !== 0 && !q.gt(0)) throw new BadRequestException("A quantidade deve ser positiva.");
    const delta = sentido === 0 ? q : q.times(sentido);
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      if (!(await repo.produtoExiste(ctx.companyId, d.produtoId))) throw new NotFoundException("Produto não encontrado.");
      const saldo = await aplicarMovimento(tx, {
        companyId: ctx.companyId, storeId: ctx.storeId, productId: d.produtoId, type: d.tipo, location: d.local,
        quantity: delta, reason: d.motivo, userId: ctx.userId, allowNegative: await repo.lojaPermiteStockNegativo(ctx.storeId),
      });
      await auditar(tx, ctx, { acao: "stock.movimento", entidade: "Product", entidadeId: d.produtoId, depois: { tipo: d.tipo, local: d.local, delta: delta.toString(), motivo: d.motivo } });
      return { saldo: { stockLoja: qty(saldo.qtyStore), stockReserva: qty(saldo.qtyReserve) } };
    });
  }

  /** Transferência entre loja e reserva. Os dois saldos mudam na mesma transação. */
  async transferir(ctx: Contexto, d: TransferenciaStockDto): Promise<SaldoResposta> {
    const q = r3(d.quantidade);
    if (!q.gt(0)) throw new BadRequestException("A quantidade deve ser positiva.");
    const origem: LocalStock = d.de === "loja" ? "LOJA" : "RESERVA";
    const destino: LocalStock = d.de === "loja" ? "RESERVA" : "LOJA";
    return emTransacao(this.db, async (tx) => {
      if (!(await this.repo.withTx(tx).produtoExiste(ctx.companyId, d.produtoId))) throw new NotFoundException("Produto não encontrado.");
      // A origem NUNCA pode ficar negativa numa transferência, independentemente da configuração da loja.
      await aplicarMovimento(tx, { companyId: ctx.companyId, storeId: ctx.storeId, productId: d.produtoId, type: "TRANSFERENCIA", location: origem, quantity: q.negated(), reason: `Transferência para ${destino.toLowerCase()}: ${d.motivo}`, userId: ctx.userId, allowNegative: false });
      const saldo = await aplicarMovimento(tx, { companyId: ctx.companyId, storeId: ctx.storeId, productId: d.produtoId, type: "TRANSFERENCIA", location: destino, quantity: q, reason: `Transferência de ${origem.toLowerCase()}: ${d.motivo}`, userId: ctx.userId, allowNegative: true });
      await auditar(tx, ctx, { acao: "stock.transferencia", entidade: "Product", entidadeId: d.produtoId, depois: { de: d.de, quantidade: q.toString() } });
      return { saldo: { stockLoja: qty(saldo.qtyStore), stockReserva: qty(saldo.qtyReserve) } };
    });
  }

  /**
   * Inventário físico: guarda-se a DIFERENÇA (contado − saldo atual) como movimento,
   * em vez de sobrescrever o saldo. Assim vendas concorrentes não são apagadas.
   */
  async inventario(ctx: Contexto, d: InventarioDto): Promise<{ ajustados: number }> {
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      const permiteNegativo = await repo.lojaPermiteStockNegativo(ctx.storeId);
      let ajustados = 0;
      for (const c of d.contagens) {
        if (!(await repo.produtoExiste(ctx.companyId, c.produtoId))) throw new NotFoundException(`Produto ${c.produtoId} não encontrado.`);
        const nivel = await repo.nivel(ctx.storeId, c.produtoId);
        const diff = r3(c.contado).minus(D(nivel?.qtyStore ?? 0));
        if (diff.isZero()) continue;
        await aplicarMovimento(tx, { companyId: ctx.companyId, storeId: ctx.storeId, productId: c.produtoId, type: "INVENTARIO", location: "LOJA", quantity: diff, reason: d.motivo, userId: ctx.userId, allowNegative: permiteNegativo });
        ajustados++;
      }
      await auditar(tx, ctx, { acao: "stock.inventario", entidade: "Store", entidadeId: ctx.storeId, depois: { ajustados, motivo: d.motivo } });
      return { ajustados };
    });
  }

  async listarMovimentos(ctx: Contexto, q: ListarMovimentosDto) {
    const { itens, total } = await this.repo.listarMovimentos(ctx.companyId, ctx.storeId, q, q);
    return paginado(itens.map(movimentoStockApi), total, q);
  }
}
