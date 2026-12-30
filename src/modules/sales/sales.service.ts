import crypto from "node:crypto";
import type { MetodoPagamento, PrismaClient, TipoDocumento } from "@prisma/client";
import { BadRequestException, BusinessRuleException, ConflictException, ForbiddenException, NotFoundException } from "../../exceptions";
import { publicarEvento } from "../../infrastructure/outbox";
import { emTransacao, eViolacaoUnica, type Tx } from "../../infrastructure/prisma";
import { D, r2, r3, soma, ZERO, type Decimal } from "../../shared/money";
import { proximoNumeroDocumento } from "../../shared/sequences";
import { verificarSegredo } from "../../shared/security";
import { pode, type Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import { registarMovimentoCaixa, sessaoAberta } from "../cash/cash.service";
import { aplicarMovimento } from "../stock/stock.core";
import { vendaParaApi, type EntradaRecibo, type EntradaVenda, type ListarVendasDto, type PagamentoEntrada, type VendaResposta } from "./sales.dto";
import type { LojaModelo, OpcoesVenda } from "./sales.model";
import { SalesRepository } from "./sales.repository";
import { avaliarPagamentos, calcularVenda } from "./sales.rules";

export type { EntradaVenda, PagamentoEntrada } from "./sales.dto";
export type { OpcoesVenda } from "./sales.model";

interface PagamentoPreparado {
  metodo: MetodoPagamento;
  valor: Decimal;
  estado: "CONFIRMADO" | "REGISTADO";
  cobrancaDbId?: string;
  charge?: { chargeId: string; entity: string | null; reference: string | null; origin: string; confirmedAt: Date | null };
}

const EXPRESS: MetodoPagamento[] = ["MULTICAIXA_QR", "MULTICAIXA_REFERENCIA"];

function hashPedido(e: EntradaVenda): string {
  // Fora do hash: o PIN (segredo) e os metadados do dispositivo (deviceId, clientRef, clientCreatedAt). Assim, o mesmo pedido
  // enviado por /sales e depois reenviado por /sync/push (venda feita sem rede) tem o MESMO hash e nunca duplica.
  const { pinGerente: _pin, deviceId: _d, clientRef: _r, clientCreatedAt: _t, ...resto } = e;
  return crypto.createHash("sha256").update(JSON.stringify(resto)).digest("hex");
}

/** Próximo número de documento (sequência atómica por loja/tipo/ano). */
async function proximoNumero(tx: Tx, storeId: string, tipo: TipoDocumento, prefixoLoja: string): Promise<string> {
  return (await proximoNumeroDocumento(tx, storeId, tipo, prefixoLoja)).numero;
}

export class SalesService {
  constructor(private readonly db: PrismaClient, private readonly repo: SalesRepository = new SalesRepository(db)) {}

  // ------------------------------------------------------------------ pagamentos
  /**
   * Valida os pagamentos e define o estado de cada um.
   *  - Dinheiro: CONFIRMADO (recebido fisicamente).
   *  - TPA/transferência: REGISTADO (declarado pelo operador; o sistema não consegue verificar).
   *  - Multicaixa Express: só aceite se a cobrança já estiver CONFIRMADA pelo gateway, com o mesmo valor e ainda não usada.
   */
  private async prepararPagamentos(repo: SalesRepository, ctx: Contexto, pagamentos: PagamentoEntrada[]): Promise<PagamentoPreparado[]> {
    const res: PagamentoPreparado[] = [];
    const usadas = new Set<string>();
    for (const p of pagamentos) {
      const valor = r2(p.valor);
      if (valor.lte(0)) throw new BadRequestException("O valor de cada pagamento deve ser positivo.");
      if (!EXPRESS.includes(p.metodo)) {
        res.push({ metodo: p.metodo, valor, estado: p.metodo === "DINHEIRO" ? "CONFIRMADO" : "REGISTADO" });
        continue;
      }
      if (!p.cobrancaId) throw new BusinessRuleException("Pagamentos Multicaixa Express exigem uma cobrança confirmada (cobrancaId).");
      if (usadas.has(p.cobrancaId)) throw new BadRequestException("A mesma cobrança não pode ser usada duas vezes.");
      usadas.add(p.cobrancaId);
      if (!/^[0-9a-fA-F-]{36}$/.test(p.cobrancaId)) throw new BusinessRuleException("Identificador de cobrança inválido.");
      const c = await repo.obterCobranca(ctx.companyId, p.cobrancaId);
      if (!c) throw new BusinessRuleException("Cobrança Multicaixa não encontrada.");
      if (c.status !== "CONFIRMADO") throw new BusinessRuleException("A cobrança Multicaixa ainda não está confirmada pelo fornecedor.");
      if (c.method !== p.metodo || !D(c.amount).eq(valor)) throw new BusinessRuleException("O método ou o valor não correspondem à cobrança confirmada.");
      if (c.consumedSaleId) throw new ConflictException("Esta cobrança já foi utilizada noutro documento.");
      res.push({ metodo: p.metodo, valor, estado: "CONFIRMADO", cobrancaDbId: c.id, charge: { chargeId: c.id, entity: c.entity, reference: c.reference, origin: c.gatewayOrigin, confirmedAt: c.confirmedAt } });
    }
    return res;
  }

  /** Associa as cobranças ao documento; falha se alguém as consumiu entretanto (corrida entre dois pedidos). */
  private async consumirCobrancas(repo: SalesRepository, preparados: PagamentoPreparado[], saleId: string): Promise<void> {
    for (const p of preparados) {
      if (!p.cobrancaDbId) continue;
      if (!(await repo.consumirCobranca(p.cobrancaDbId, saleId))) throw new ConflictException("Esta cobrança já foi utilizada noutro documento.");
    }
  }

  private pagamentosParaGravar(ctx: Contexto, pagamentos: PagamentoPreparado[]) {
    return pagamentos.map((p) => ({
      companyId: ctx.companyId, method: p.metodo, amount: p.valor.toString(), status: p.estado,
      chargeId: p.charge?.chargeId, entity: p.charge?.entity, reference: p.charge?.reference, gatewayOrigin: p.charge?.origin, confirmedAt: p.charge?.confirmedAt ?? undefined,
    }));
  }

  // ------------------------------------------------------------------ criar venda
  async criar(ctx: Contexto, e: EntradaVenda, o: OpcoesVenda = { origem: "online" }): Promise<{ venda: VendaResposta; repetida: boolean }> {
    const hash = hashPedido(e);
    // 1) Idempotência: o mesmo pedido repetido devolve a venda original em vez de duplicar.
    const existente = await this.repo.obterPorChave(ctx.companyId, e.idempotencyKey);
    if (existente) return this.devolverRepetida(existente, hash);

    const loja = await this.repo.obterLoja(ctx.storeId);

    // 2) Autorização de desconto (permissão ou PIN do gerente) — decidida no servidor.
    const desconto = r2(e.desconto);
    if (desconto.isNegative()) throw new BadRequestException("O desconto não pode ser negativo.");
    let descontoAutorizado = false;
    if (desconto.gt(0)) {
      if (pode(ctx, "descontos.aplicar")) descontoAutorizado = true;
      else if (e.pinGerente && loja.managerPinHash && (await verificarSegredo(loja.managerPinHash, e.pinGerente))) descontoAutorizado = true;
      else {
        await auditar(this.db, ctx, { acao: "venda.desconto_recusado", entidade: "Store", entidadeId: ctx.storeId });
        throw new ForbiddenException("O seu perfil não tem permissão para aplicar descontos (ou o PIN do gerente está incorreto).");
      }
    }

    try {
      const id = await emTransacao(this.db, (tx) => this.criarNaTransacao(tx, ctx, e, o, loja, desconto, descontoAutorizado, hash));
      return { venda: vendaParaApi(await this.repo.obterCompletaOuFalhar(id)), repetida: false };
    } catch (err) {
      // Dois pedidos iguais em simultâneo: o segundo cai aqui e recebe a venda do primeiro.
      if (eViolacaoUnica(err, "idempotencyKey")) {
        const v = await this.repo.obterPorChave(ctx.companyId, e.idempotencyKey);
        if (v) return this.devolverRepetida(v, hash);
      }
      throw err;
    }
  }

  private devolverRepetida(v: Awaited<ReturnType<SalesRepository["obterCompletaOuFalhar"]>>, hash: string) {
    if (v.requestHash && v.requestHash !== hash) throw new ConflictException("Esta chave de idempotência já foi usada com um conteúdo diferente.");
    return { venda: vendaParaApi(v), repetida: true };
  }

  private async criarNaTransacao(tx: Tx, ctx: Contexto, e: EntradaVenda, o: OpcoesVenda, loja: Pick<LojaModelo, "allowNegativeStock" | "documentPrefix">, desconto: Decimal, descontoAutorizado: boolean, hash: string): Promise<string> {
    const repo = this.repo.withTx(tx);
    if (e.itens.length === 0) throw new BadRequestException("A venda precisa de pelo menos um item.");
    const sessao = await sessaoAberta(tx, ctx.storeId);
    if (e.tipo === "FATURA_RECIBO" && !sessao) throw new BusinessRuleException("Abra a caixa antes de registar vendas.", { codigo: "SEM_CAIXA_ABERTA" });

    if (e.clienteId && !(await repo.clienteExiste(ctx.companyId, e.clienteId))) throw new BadRequestException("Cliente inválido.");
    if (e.tipo === "FATURA" && !e.clienteId) throw new BusinessRuleException("Uma fatura a crédito exige cliente.");

    // Preços, custos e taxas vêm SEMPRE da base de dados; o cliente só indica produto e quantidade.
    const ids = [...new Set(e.itens.map((i) => i.produtoId))];
    const produtos = await repo.produtosParaVenda(ctx.companyId, ids);
    const porId = new Map(produtos.map((p) => [p.id, p]));
    const linhas = e.itens.map((i) => {
      const p = porId.get(i.produtoId);
      if (!p) throw new BusinessRuleException("Produto inexistente na venda.", { produtoId: i.produtoId });
      if (!p.active) throw new BusinessRuleException(`O produto "${p.name}" está inativo.`);
      const q = r3(i.qtd);
      if (q.lte(0)) throw new BadRequestException("As quantidades devem ser positivas.");
      return { p, qtd: q, precoVisto: i.precoVisto };
    });

    // Conflito de preço: o dispositivo viu um preço diferente do atual. Nunca se escolhe em silêncio.
    if (!o.aceitarPrecoServidor) {
      const divergentes = linhas.filter((l) => l.precoVisto !== undefined && !D(l.precoVisto).eq(l.p.price));
      if (divergentes.length) {
        throw new ConflictException("O preço de alguns produtos mudou desde que o dispositivo os viu.", divergentes.map((l) => ({ produtoId: l.p.id, precoVisto: l.precoVisto, precoAtual: D(l.p.price).toFixed(2) })), "CONFLITO_PRECO");
      }
    }

    // Totais definitivos (regras puras em sales.rules.ts, testadas sem base de dados).
    const calc = calcularVenda(linhas.map((l) => ({ preco: D(l.p.price), qtd: l.qtd, taxaPct: D(l.p.taxRate.percentage) })), desconto);
    const descontos = calc.linhas.map((l) => l.desconto);

    // Pagamentos
    const pagamentos = await this.prepararPagamentos(repo, ctx, e.pagamentos);
    let recebido: Decimal = ZERO;
    let troco: Decimal = ZERO;
    if (e.tipo === "FATURA_RECIBO") {
      // Tem de cobrir o total; só o numerário gera troco (eletrónicos não podem exceder o total).
      const av = avaliarPagamentos(calc.total, pagamentos.map((p) => ({ metodo: p.metodo, valor: p.valor })), "FATURA_RECIBO");
      recebido = av.recebido;
      troco = av.troco;
    } else if (pagamentos.length > 0) {
      throw new BusinessRuleException("Uma fatura a crédito não recebe pagamentos: registe depois um recibo.");
    }

    const saleId = crypto.randomUUID();
    const numero = await proximoNumero(tx, ctx.storeId, e.tipo, loja.documentPrefix);
    await repo.criar({
      id: saleId, companyId: ctx.companyId, storeId: ctx.storeId, number: numero, type: e.tipo, status: e.tipo === "FATURA_RECIBO" ? "PAGA" : "PENDENTE",
      customerId: e.clienteId ?? null, userId: ctx.userId, cashSessionId: sessao?.id ?? null,
      subtotal: calc.subtotal.toString(), discount: calc.desconto.toString(), total: calc.total.toString(), tax: calc.imposto.toString(),
      received: recebido.toString(), change: troco.toString(), discountAuthorized: descontoAutorizado,
      idempotencyKey: e.idempotencyKey, requestHash: hash, deviceId: e.deviceId, clientRef: e.clientRef, deviceCreatedAt: e.clientCreatedAt,
      lines: {
        create: linhas.map((l, i) => ({ productId: l.p.id, name: l.p.name, code: l.p.code, qty: l.qtd.toString(), unitPrice: D(l.p.price).toString(), unitCost: D(l.p.cost).toString(), taxPct: D(l.p.taxRate.percentage).toString(), discount: descontos[i]!.toString() })),
      },
      payments: { create: this.pagamentosParaGravar(ctx, pagamentos) },
    });
    await this.consumirCobrancas(repo, pagamentos, saleId);

    // Stock: uma saída atómica por linha. Em vendas vindas da fila offline a mercadoria já saiu,
    // por isso o saldo pode ficar negativo e gera-se um alerta de conflito de stock.
    const permitirNegativo = loja.allowNegativeStock || o.origem === "sync";
    for (const l of linhas) {
      await aplicarMovimento(tx, { companyId: ctx.companyId, storeId: ctx.storeId, productId: l.p.id, type: "VENDA", location: "LOJA", quantity: l.qtd.negated(), reason: `Venda ${numero}`, userId: ctx.userId, saleId, allowNegative: permitirNegativo });
      if (o.origem === "sync") {
        const saldo = await repo.saldoLoja(ctx.storeId, l.p.id);
        if (saldo !== null && D(saldo).isNegative()) {
          await publicarEvento(tx, { companyId: ctx.companyId, tipo: "sync.stock_negative", payload: { storeId: ctx.storeId, nome: l.p.name, numero, saldo: D(saldo).toFixed(3) }, dedupeKey: `sync.stock_negative:${saleId}:${l.p.id}` });
        }
      }
    }

    // Caixa: regista cada pagamento. No dinheiro, o troco devolvido sai do valor líquido.
    if (e.tipo === "FATURA_RECIBO" && sessao) {
      for (const p of pagamentos) {
        const liquido = p.metodo === "DINHEIRO" ? p.valor.minus(troco) : p.valor;
        if (liquido.isZero()) continue;
        await registarMovimentoCaixa(tx, { companyId: ctx.companyId, storeId: ctx.storeId, sessionId: sessao.id, type: "VENDA", method: p.metodo, amount: liquido, description: `Venda ${numero}`, userId: ctx.userId, saleId });
      }
    }

    await publicarEvento(tx, { companyId: ctx.companyId, tipo: "sale.completed", payload: { storeId: ctx.storeId, vendaId: saleId, numero, total: calc.total.toFixed(2) }, dedupeKey: `sale.completed:${saleId}` });
    await auditar(tx, ctx, { acao: "venda.criada", entidade: "Sale", entidadeId: saleId, depois: { numero, total: calc.total.toFixed(2), desconto: calc.desconto.toFixed(2), descontoAutorizado, origem: o.origem } });
    return saleId;
  }

  // ------------------------------------------------------------------ recibo de fatura pendente
  async registarRecibo(ctx: Contexto, faturaId: string, e: EntradaRecibo): Promise<{ venda: VendaResposta; repetida: boolean }> {
    const repetido = await this.repo.obterPorChave(ctx.companyId, e.idempotencyKey);
    if (repetido) return { venda: vendaParaApi(repetido), repetida: true };
    const loja = await this.repo.obterLoja(ctx.storeId);
    try {
      const id = await emTransacao(this.db, async (tx) => {
        const repo = this.repo.withTx(tx);
        const fatura = await repo.obterDaLoja(ctx.companyId, ctx.storeId, faturaId);
        if (!fatura || fatura.type !== "FATURA") throw new NotFoundException("Fatura não encontrada.");
        if (fatura.status !== "PENDENTE") throw new BusinessRuleException("Só faturas pendentes podem receber pagamentos.");
        const sessao = await sessaoAberta(tx, ctx.storeId);
        if (!sessao) throw new BusinessRuleException("Abra a caixa antes de registar recebimentos.", { codigo: "SEM_CAIXA_ABERTA" });
        const pagamentos = await this.prepararPagamentos(repo, ctx, e.pagamentos);
        if (pagamentos.length === 0) throw new BadRequestException("Indique pelo menos um pagamento.");
        const valor = r2(soma(pagamentos.map((p) => p.valor)));
        const emDivida = r2(D(fatura.total).minus(D(await repo.totalRecebidoPorRecibos(fatura.id) ?? 0)));
        if (valor.gt(emDivida)) throw new BusinessRuleException(`O valor excede o montante em dívida (${emDivida.toFixed(2)} Kz).`);
        const saleId = crypto.randomUUID();
        const numero = await proximoNumero(tx, ctx.storeId, "RECIBO", loja.documentPrefix);
        await repo.criar({
          id: saleId, companyId: ctx.companyId, storeId: ctx.storeId, number: numero, type: "RECIBO", status: "PAGA", customerId: fatura.customerId, userId: ctx.userId, cashSessionId: sessao.id,
          subtotal: valor.toString(), discount: "0", total: valor.toString(), tax: "0", received: valor.toString(), change: "0", referenceSaleId: fatura.id, idempotencyKey: e.idempotencyKey,
          payments: { create: this.pagamentosParaGravar(ctx, pagamentos) },
        });
        await this.consumirCobrancas(repo, pagamentos, saleId);
        for (const p of pagamentos) {
          await registarMovimentoCaixa(tx, { companyId: ctx.companyId, storeId: ctx.storeId, sessionId: sessao.id, type: "RECEBIMENTO", method: p.metodo, amount: p.valor, description: `Recibo ${numero} (fatura ${fatura.number})`, userId: ctx.userId, saleId });
        }
        if (valor.eq(emDivida)) await repo.marcarPaga(fatura.id);
        await auditar(tx, ctx, { acao: "recibo.criado", entidade: "Sale", entidadeId: saleId, depois: { numero, fatura: fatura.number, valor: valor.toFixed(2) } });
        return saleId;
      });
      return { venda: vendaParaApi(await this.repo.obterCompletaOuFalhar(id)), repetida: false };
    } catch (err) {
      if (eViolacaoUnica(err, "idempotencyKey")) {
        const v = await this.repo.obterPorChave(ctx.companyId, e.idempotencyKey);
        if (v) return { venda: vendaParaApi(v), repetida: true };
      }
      throw err;
    }
  }

  // ------------------------------------------------------------------ anulação → nota de crédito
  /**
   * Regra de anulação: nunca se apaga nem altera uma venda. Emite-se uma NOTA DE CRÉDITO que
   * repõe o stock e devolve o numerário recebido; a fatura original fica marcada como ANULADA.
   */
  async anular(ctx: Contexto, saleId: string, motivo: string): Promise<VendaResposta> {
    const loja = await this.repo.obterLoja(ctx.storeId);
    const id = await emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      const original = await repo.obterDaLojaComLinhas(ctx.companyId, ctx.storeId, saleId);
      if (!original) throw new NotFoundException("Documento não encontrado.");
      if (original.type !== "FATURA" && original.type !== "FATURA_RECIBO") throw new BusinessRuleException("Só faturas e faturas-recibo podem ser anuladas.");
      if (original.status === "ANULADA") {
        const nc = await repo.notaCreditoDe(original.id);
        if (nc) return nc.id; // pedido repetido: devolve a mesma nota de crédito
        throw new BusinessRuleException("O documento já está anulado.");
      }
      // Reivindicação atómica: só um pedido consegue passar de "não anulada" para ANULADA.
      if (!(await repo.anularSeNaoAnulada(original.id, motivo))) throw new ConflictException("O documento foi anulado por outro pedido.");

      const recibos = await repo.idsRecibosAtivos(original.id);
      await repo.anularVarias(recibos, `Fatura anulada: ${motivo}`);

      // Numerário a devolver = dinheiro recebido na venda + nos recibos associados.
      const devolverDinheiro = r2(D((await repo.numerarioRecebido([original.id, ...recibos])) ?? 0));
      const sessao = await sessaoAberta(tx, ctx.storeId);
      if (devolverDinheiro.gt(0) && !sessao) throw new BusinessRuleException("Abra a caixa para devolver o numerário desta anulação.", { codigo: "SEM_CAIXA_ABERTA" });

      const ncId = crypto.randomUUID();
      const numero = await proximoNumero(tx, ctx.storeId, "NOTA_CREDITO", loja.documentPrefix);
      await repo.criar({
        id: ncId, companyId: ctx.companyId, storeId: ctx.storeId, number: numero, type: "NOTA_CREDITO", status: "PAGA", customerId: original.customerId, userId: ctx.userId, cashSessionId: sessao?.id ?? null,
        subtotal: original.subtotal, discount: original.discount, total: original.total, tax: original.tax, received: "0", change: "0", referenceSaleId: original.id, reason: motivo,
        lines: { create: original.lines.map((l) => ({ productId: l.productId, name: l.name, code: l.code, qty: l.qty, unitPrice: l.unitPrice, unitCost: l.unitCost, taxPct: l.taxPct, discount: l.discount })) },
      });
      for (const l of original.lines) {
        await aplicarMovimento(tx, { companyId: ctx.companyId, storeId: ctx.storeId, productId: l.productId, type: "DEVOLUCAO", location: "LOJA", quantity: D(l.qty), reason: `Anulação ${original.number} (${numero})`, userId: ctx.userId, saleId: ncId, allowNegative: true });
      }
      if (devolverDinheiro.gt(0) && sessao) {
        await registarMovimentoCaixa(tx, { companyId: ctx.companyId, storeId: ctx.storeId, sessionId: sessao.id, type: "DEVOLUCAO", method: "DINHEIRO", amount: devolverDinheiro.negated(), description: `Devolução ${numero}`, userId: ctx.userId, saleId: ncId });
      }
      await publicarEvento(tx, { companyId: ctx.companyId, tipo: "sale.voided", payload: { storeId: ctx.storeId, numero: original.number, notaCredito: numero, total: D(original.total).toFixed(2) }, dedupeKey: `sale.voided:${original.id}` });
      await auditar(tx, ctx, { acao: "venda.anulada", entidade: "Sale", entidadeId: original.id, depois: { notaCredito: numero, motivo, numerarioDevolvido: devolverDinheiro.toFixed(2) } });
      return ncId;
    });
    return vendaParaApi(await this.repo.obterCompletaOuFalhar(id));
  }

  // ------------------------------------------------------------------ consultas
  async listar(ctx: Contexto, f: ListarVendasDto) {
    const { itens, total } = await this.repo.listar(ctx.companyId, ctx.storeId, f, f);
    return { total, itens: itens.map(vendaParaApi) };
  }

  async obter(ctx: Contexto, id: string): Promise<VendaResposta> {
    const v = await this.repo.obter(ctx.companyId, id);
    if (!v) throw new NotFoundException("Documento não encontrado.");
    return vendaParaApi(v);
  }
}
