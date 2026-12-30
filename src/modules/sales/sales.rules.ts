import { D, ZERO, type Decimal } from "../../shared/money";
import { distribuirDesconto, totaisLinhas } from "../../shared/calc";
import { erros } from "../../shared/errors";
import type { Metodo } from "../../shared/labels";

// Regras PURAS de venda (sem base de dados): fáceis de testar com Vitest.

export interface ItemCalculo {
  preco: Decimal; // unitário com imposto (preço do SERVIDOR)
  qtd: Decimal;
  taxaPct: Decimal;
}

/** Calcula linhas e totais definitivos. O desconto total é distribuído proporcionalmente. */
export function calcularVenda(itens: ItemCalculo[], descontoTotal: Decimal) {
  const brutos = itens.map((i) => i.preco.times(i.qtd));
  const bruto = brutos.reduce((a, b) => a.plus(b), ZERO);
  if (descontoTotal.isNegative()) throw erros.pedidoInvalido("O desconto não pode ser negativo.");
  if (descontoTotal.gt(bruto)) throw erros.regraNegocio("O desconto não pode exceder o valor da venda.");
  const descontos = distribuirDesconto(brutos, descontoTotal);
  const linhas = itens.map((i, idx) => ({ preco: i.preco, qtd: i.qtd, taxaPct: i.taxaPct, desconto: descontos[idx]! }));
  return { linhas, ...totaisLinhas(linhas) };
}

export interface PagamentoEntrada {
  metodo: Metodo;
  valor: Decimal;
}

export interface AvaliacaoPagamentos {
  recebido: Decimal;
  troco: Decimal;
  numerarioLiquido: Decimal; // dinheiro que realmente fica na gaveta (recebido em dinheiro − troco)
  pago: Decimal; // valor efetivamente imputado à fatura (recebido − troco)
  estado: "PAGA" | "PENDENTE";
}

/**
 * Regras de pagamento:
 *  - FATURA_RECIBO: tem de cobrir o total;
 *  - FATURA (crédito): pode ficar parcial/zero → PENDENTE;
 *  - só o DINHEIRO pode gerar troco; pagamentos não-numerário não podem exceder o total.
 */
export function avaliarPagamentos(total: Decimal, pagamentos: PagamentoEntrada[], tipo: "FATURA" | "FATURA_RECIBO"): AvaliacaoPagamentos {
  if (pagamentos.some((p) => p.valor.lte(0))) throw erros.pedidoInvalido("Os valores de pagamento devem ser positivos.");
  const recebido = pagamentos.reduce((a, p) => a.plus(p.valor), ZERO);
  const dinheiro = pagamentos.filter((p) => p.metodo === "DINHEIRO").reduce((a, p) => a.plus(p.valor), ZERO);
  const outros = recebido.minus(dinheiro);
  if (outros.gt(total)) throw erros.regraNegocio("Os pagamentos eletrónicos/bancários não podem exceder o total da venda.");
  const troco = recebido.gt(total) ? recebido.minus(total) : ZERO;
  if (troco.gt(dinheiro)) throw erros.regraNegocio("O troco só pode ser dado a partir de pagamento em dinheiro.");
  if (tipo === "FATURA_RECIBO" && recebido.lt(total)) throw erros.regraNegocio("O valor recebido é inferior ao total da venda.");
  const pago = recebido.minus(troco);
  return { recebido, troco, numerarioLiquido: dinheiro.minus(troco), pago, estado: pago.gte(total) ? "PAGA" : "PENDENTE" };
}

/** Formata o número do documento: "KM FT 2026/000012". */
export function formatarNumero(prefixo: string, tipoPrefixo: string, ano: number, seq: number): string {
  return `${prefixo} ${tipoPrefixo} ${ano}/${String(seq).padStart(6, "0")}`.trim();
}

export function precoIgual(a: Decimal, b: Decimal): boolean {
  return D(a).eq(D(b));
}
