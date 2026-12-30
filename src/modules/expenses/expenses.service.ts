import type { PrismaClient } from "@prisma/client";
import { BadRequestException, BusinessRuleException } from "../../exceptions";
import { emTransacao } from "../../infrastructure/prisma";
import { D } from "../../shared/money";
import { paginado } from "../../shared/pagination";
import type { Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import { numerarioEsperado, registarMovimentoCaixa, sessaoAberta } from "../cash/cash.service";
import { despesaApi, type CriarDespesaDto, type DespesaResposta, type ListarDespesasDto } from "./expenses.dto";
import { ExpensesRepository } from "./expenses.repository";

export class ExpensesService {
  constructor(private readonly db: PrismaClient, private readonly repo: ExpensesRepository = new ExpensesRepository(db)) {}

  async criar(ctx: Contexto, d: CriarDespesaDto, dispositivoId?: string, syncOpId?: string): Promise<DespesaResposta> {
    // Idempotência da sincronização: a mesma operação offline nunca gera duas despesas.
    if (syncOpId) {
      const repetida = await this.repo.obterPorOperacaoSync(ctx.companyId, syncOpId);
      if (repetida) return despesaApi(repetida);
    }
    const valor = D(d.valor);
    if (valor.lte(0)) throw new BadRequestException("O valor deve ser positivo.");
    // Pagar pela caixa só faz sentido em dinheiro.
    if (d.pagaPelaCaixa && d.metodo !== "DINHEIRO") throw new BusinessRuleException("Despesas pagas pela caixa têm de ser em dinheiro.");
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      let sessaoId: string | null = null;
      if (d.pagaPelaCaixa) {
        const s = await sessaoAberta(tx, ctx.storeId);
        if (!s) throw new BusinessRuleException("Abra a caixa para pagar despesas pela caixa.", { codigo: "SEM_CAIXA_ABERTA" });
        if (valor.gt(await numerarioEsperado(tx, s.id))) throw new BusinessRuleException("Numerário insuficiente na caixa.");
        sessaoId = s.id;
      }
      const e = await repo.criar({
        companyId: ctx.companyId, storeId: ctx.storeId, description: d.descricao, category: d.categoria, amount: d.valor, date: new Date(d.data),
        method: d.metodo, notes: d.obs, paidFromCash: d.pagaPelaCaixa, userId: ctx.userId, deviceId: dispositivoId ?? null, syncOpId: syncOpId ?? null,
      });
      if (sessaoId) {
        await registarMovimentoCaixa(tx, { companyId: ctx.companyId, storeId: ctx.storeId, sessionId: sessaoId, type: "DESPESA", method: "DINHEIRO", amount: valor.neg(), description: d.descricao, userId: ctx.userId, expenseId: e.id });
      }
      await auditar(tx, ctx, { acao: "despesa.registada", entidade: "Expense", entidadeId: e.id, depois: { valor: d.valor, categoria: d.categoria, pagaPelaCaixa: d.pagaPelaCaixa } });
      return despesaApi(e);
    });
  }

  async listar(ctx: Contexto, q: ListarDespesasDto) {
    const { itens, total } = await this.repo.listar(ctx.companyId, ctx.storeId, q, q);
    return paginado(itens.map(despesaApi), total, q);
  }
}
