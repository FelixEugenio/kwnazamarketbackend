import type { PrismaClient } from "@prisma/client";
import { BadRequestException, BusinessRuleException, ConflictException, NotFoundException } from "../../exceptions";
import { publicarEvento } from "../../infrastructure/outbox";
import { emTransacao, eViolacaoUnica, type Db, type Tx } from "../../infrastructure/prisma";
import { money, r2, soma } from "../../shared/money";
import type { Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import { movimentoApi, sessaoApi, type FecharCaixaDto, type MovimentoCaixaResposta, type MovimentoManualDto, type SessaoCaixaResposta } from "./cash.dto";
import type { NovoMovCaixa } from "./cash.model";
import { CashRepository } from "./cash.repository";

export type { NovoMovCaixa } from "./cash.model";

// Funções partilhadas com outros módulos (vendas, despesas): mantêm a assinatura antiga e delegam no repository.
export function sessaoAberta(db: Db, storeId: string) {
  return new CashRepository(db).sessaoAberta(storeId);
}

export async function registarMovimentoCaixa(tx: Tx, m: NovoMovCaixa): Promise<void> {
  await new CashRepository(tx).criarMovimento(m);
}

/** Numerário esperado na gaveta = só movimentos em DINHEIRO (pagamentos eletrónicos nunca entram na gaveta). */
export async function numerarioEsperado(db: Db, sessionId: string) {
  const movs = await new CashRepository(db).valoresEmDinheiro(sessionId);
  return r2(soma(movs.map((m) => m.amount)));
}

export class CashService {
  constructor(private readonly db: PrismaClient, private readonly repo: CashRepository = new CashRepository(db)) {}

  async abrir(ctx: Contexto, fundo: string): Promise<SessaoCaixaResposta> {
    try {
      return await emTransacao(this.db, async (tx) => {
        const repo = this.repo.withTx(tx);
        const s = await repo.criarSessao({ companyId: ctx.companyId, storeId: ctx.storeId, userId: ctx.userId, fundo });
        await repo.criarMovimento({ companyId: ctx.companyId, storeId: ctx.storeId, sessionId: s.id, type: "ABERTURA", method: "DINHEIRO", amount: fundo, description: "Fundo de caixa", userId: ctx.userId });
        await auditar(tx, ctx, { acao: "caixa.aberta", entidade: "CashSession", entidadeId: s.id, depois: { fundo: money(fundo) } });
        await publicarEvento(tx, { companyId: ctx.companyId, tipo: "cash.opened", payload: { storeId: ctx.storeId, sessionId: s.id, fundo: money(fundo) } });
        return sessaoApi(s);
      });
    } catch (e) {
      if (eViolacaoUnica(e)) throw new ConflictException("Já existe uma caixa aberta nesta loja.");
      throw e;
    }
  }

  async atual(ctx: Contexto) {
    const s = await this.repo.sessaoAberta(ctx.storeId);
    if (!s) return { sessao: null };
    const esperado = await numerarioEsperado(this.db, s.id);
    return { sessao: sessaoApi(s), numerarioEsperado: money(esperado) };
  }

  async movimentoManual(ctx: Contexto, d: MovimentoManualDto) {
    const valor = r2(d.valor);
    if (!valor.gt(0)) throw new BadRequestException("O valor deve ser positivo.");
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      const s = await repo.sessaoAberta(ctx.storeId);
      if (!s) throw new BusinessRuleException("Não existe caixa aberta.");
      if (d.tipo === "saida" && (await numerarioEsperado(tx, s.id)).lt(valor)) throw new BusinessRuleException("A saída excede o numerário existente na caixa.");
      await repo.criarMovimento({ companyId: ctx.companyId, storeId: ctx.storeId, sessionId: s.id, type: d.tipo === "entrada" ? "ENTRADA" : "SAIDA", method: "DINHEIRO", amount: d.tipo === "entrada" ? valor : valor.negated(), description: d.descricao, userId: ctx.userId });
      await auditar(tx, ctx, { acao: "caixa.movimento_manual", entidade: "CashSession", entidadeId: s.id, depois: { tipo: d.tipo, valor: money(valor), descricao: d.descricao } });
      return { ok: true };
    });
  }

  async fechar(ctx: Contexto, d: FecharCaixaDto) {
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      const s = await repo.sessaoAberta(ctx.storeId);
      if (!s) throw new BusinessRuleException("Não existe caixa aberta.");
      const esperado = await numerarioEsperado(tx, s.id);
      const contado = r2(d.contado);
      const diferenca = r2(contado.minus(esperado));
      // Uma diferença exige justificação (rastreabilidade).
      if (!diferenca.isZero() && d.obs.trim().length < 3) throw new BusinessRuleException("Existe diferença de caixa: indique uma observação.");
      const fechada = await repo.fecharSessao(s.id, { contado: contado.toString(), esperado: esperado.toString(), diferenca: diferenca.toString(), obs: d.obs });
      await auditar(tx, ctx, { acao: "caixa.fechada", entidade: "CashSession", entidadeId: s.id, depois: { esperado: money(esperado), contado: money(contado), diferenca: money(diferenca) } });
      await publicarEvento(tx, { companyId: ctx.companyId, tipo: "cash.closed", payload: { storeId: ctx.storeId, sessionId: s.id } });
      if (!diferenca.isZero()) {
        await publicarEvento(tx, { companyId: ctx.companyId, tipo: "cash.difference", dedupeKey: `cash.difference:${s.id}`, payload: { storeId: ctx.storeId, sessionId: s.id, diferenca: money(diferenca) } });
      }
      return { sessao: sessaoApi(fechada), esperado: money(esperado), diferenca: money(diferenca) };
    });
  }

  async listarSessoes(ctx: Contexto): Promise<SessaoCaixaResposta[]> {
    return (await this.repo.listarSessoes(ctx.companyId, ctx.storeId)).map(sessaoApi);
  }

  async movimentos(ctx: Contexto, sessionId: string): Promise<MovimentoCaixaResposta[]> {
    if (!(await this.repo.obterSessao(ctx.companyId, sessionId))) throw new NotFoundException("Sessão de caixa não encontrada.");
    return (await this.repo.listarMovimentos(sessionId)).map(movimentoApi);
  }
}
