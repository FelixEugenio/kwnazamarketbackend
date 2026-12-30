import type { PrismaClient } from "@prisma/client";
import { BadRequestException, BusinessRuleException, ConflictException, NotFoundException } from "../../exceptions";
import { publicarEvento } from "../../infrastructure/outbox";
import { emTransacao } from "../../infrastructure/prisma";
import { totaisCompra } from "../../shared/calc";
import { D, money } from "../../shared/money";
import { paginado } from "../../shared/pagination";
import { proximoNumeroCompra } from "../../shared/sequences";
import { maquinaCompra } from "../../shared/stateMachine";
import type { Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import { aplicarMovimento } from "../stock/stock.core";
import { compraApi, type CompraResposta, type CriarCompraDto, type ListarComprasDto } from "./purchases.dto";
import type { DadosCompraModelo } from "./purchases.model";
import { PurchasesRepository } from "./purchases.repository";

export class PurchasesService {
  constructor(private readonly db: PrismaClient, private readonly repo: PurchasesRepository = new PurchasesRepository(db)) {}

  /** Valida referências da empresa, calcula os totais no servidor e devolve os dados prontos para gravar. */
  private async preparar(repo: PurchasesRepository, ctx: Contexto, d: CriarCompraDto): Promise<DadosCompraModelo> {
    if (!(await repo.fornecedorExiste(ctx.companyId, d.fornecedorId))) throw new BadRequestException("Fornecedor inválido.");
    const taxa = await repo.obterTaxa(ctx.companyId, d.taxaId);
    if (!taxa) throw new BadRequestException("Taxa inválida.");
    const ids = Array.from(new Set(d.linhas.map((l) => l.produtoId)));
    if ((await repo.contarProdutos(ctx.companyId, ids)) !== ids.length) throw new BadRequestException("Produto inválido na compra.");
    const t = totaisCompra(d.linhas.map((l) => ({ qtd: l.qtd, custo: l.custo })), d.desconto, taxa.percentage);
    if (D(d.desconto).gt(t.subtotal)) throw new BusinessRuleException("O desconto excede o subtotal.");
    return {
      supplierId: d.fornecedorId, reference: d.referencia, date: new Date(d.data), discount: t.desconto.toString(), taxRateId: d.taxaId, status: d.estado,
      subtotal: t.subtotal.toString(), tax: t.imposto.toString(), total: t.total.toString(),
      lines: d.linhas.map((l) => ({ productId: l.produtoId, qty: l.qtd, unitCost: l.custo })),
    };
  }

  async criar(ctx: Contexto, d: CriarCompraDto): Promise<CompraResposta> {
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      const dados = await this.preparar(repo, ctx, d);
      const numero = await proximoNumeroCompra(tx, ctx.storeId, await repo.prefixoDocumentos(ctx.storeId));
      const c = await repo.criar(ctx.companyId, ctx.storeId, numero, dados);
      await auditar(tx, ctx, { acao: "compra.criada", entidade: "Purchase", entidadeId: c.id, depois: { numero: c.number, total: money(c.total) } });
      return compraApi(c);
    });
  }

  async atualizar(ctx: Contexto, id: string, d: CriarCompraDto): Promise<CompraResposta> {
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      const atual = await repo.obter(ctx.companyId, ctx.storeId, id);
      if (!atual) throw new NotFoundException("Compra não encontrada.");
      if (atual.status === "RECEBIDA") throw new BusinessRuleException("Uma compra recebida já não pode ser alterada.");
      const c = await repo.substituir(id, await this.preparar(repo, ctx, d));
      await auditar(tx, ctx, { acao: "compra.atualizada", entidade: "Purchase", entidadeId: id, depois: { total: money(c.total) } });
      return compraApi(c);
    });
  }

  /** Receção de mercadoria: entra no stock UMA só vez (reivindicação atómica do estado). */
  async receber(ctx: Contexto, id: string): Promise<CompraResposta> {
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      const c = await repo.obter(ctx.companyId, ctx.storeId, id);
      if (!c) throw new NotFoundException("Compra não encontrada.");
      maquinaCompra.garantir(c.status, "RECEBIDA");
      if (!(await repo.reivindicarRececao(id))) throw new ConflictException("Esta compra já foi recebida.");
      // Ordem estável por produto: evita deadlocks entre receções simultâneas.
      for (const l of [...c.lines].sort((a, b) => a.productId.localeCompare(b.productId))) {
        await aplicarMovimento(tx, { companyId: ctx.companyId, storeId: ctx.storeId, productId: l.productId, type: "COMPRA", location: "LOJA", quantity: D(l.qty), reason: `Compra ${c.number}`, userId: ctx.userId, purchaseId: c.id, allowNegative: true });
        await repo.atualizarCustoProduto(l.productId, l.unitCost);
      }
      await auditar(tx, ctx, { acao: "compra.recebida", entidade: "Purchase", entidadeId: id, depois: { numero: c.number, linhas: c.lines.length } });
      await publicarEvento(tx, { companyId: ctx.companyId, tipo: "purchase.received", payload: { storeId: ctx.storeId, numero: c.number, total: money(c.total) } });
      return compraApi(await repo.obterOuFalhar(id));
    });
  }

  async listar(ctx: Contexto, q: ListarComprasDto) {
    const { itens, total } = await this.repo.listar(ctx.companyId, ctx.storeId, q.estado, q);
    return paginado(itens.map(compraApi), total, q);
  }

  async obter(ctx: Contexto, id: string): Promise<CompraResposta> {
    const c = await this.repo.obter(ctx.companyId, ctx.storeId, id);
    if (!c) throw new NotFoundException("Compra não encontrada.");
    return compraApi(c);
  }
}
