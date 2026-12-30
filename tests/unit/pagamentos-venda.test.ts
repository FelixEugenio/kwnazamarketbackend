import { describe, expect, it } from "vitest";
import { avaliarPagamentos, calcularVenda } from "../../src/modules/sales/sales.rules";
import { D } from "../../src/shared/money";
import { AppError } from "../../src/shared/errors";

// Regras PURAS usadas pelo SalesService (os preços chegam já da base de dados, nunca do cliente).
const item = (preco: string, qtd: string, taxaPct = "14") => ({ preco: D(preco), qtd: D(qtd), taxaPct: D(taxaPct) });

describe("calcularVenda — totais definitivos calculados no servidor", () => {
  it("soma linhas com preços com imposto incluído", () => {
    const r = calcularVenda([item("114", "2"), item("50", "1", "0")], D(0));
    expect(r.total.toFixed(2)).toBe("278.00");
    // 228 de produto a 14% → imposto = 228 − 228/1.14 = 28.00
    expect(r.imposto.toFixed(2)).toBe("28.00");
  });
  it("distribui o desconto pelas linhas sem perder cêntimos", () => {
    const r = calcularVenda([item("100", "1"), item("100", "1"), item("100", "1")], D("10"));
    expect(r.linhas.map((l) => l.desconto.toFixed(2))).toEqual(["3.33", "3.33", "3.34"]);
    expect(r.total.toFixed(2)).toBe("290.00");
  });
  it("rejeita desconto superior ao valor da venda", () => {
    expect(() => calcularVenda([item("114", "1")], D(500))).toThrow(/desconto/i);
  });
  it("rejeita desconto negativo", () => {
    expect(() => calcularVenda([item("114", "1")], D(-1))).toThrow(AppError);
  });
  it("aceita quantidades fracionadas (venda ao peso)", () => {
    const r = calcularVenda([item("1000", "0.350", "0")], D(0));
    expect(r.total.toFixed(2)).toBe("350.00");
  });
});

describe("avaliarPagamentos", () => {
  it("dinheiro a mais gera troco e o numerário líquido é o total", () => {
    const r = avaliarPagamentos(D("278"), [{ metodo: "DINHEIRO", valor: D("300") }], "FATURA_RECIBO");
    expect(r.troco.toFixed(2)).toBe("22.00");
    expect(r.numerarioLiquido.toFixed(2)).toBe("278.00");
    expect(r.estado).toBe("PAGA");
  });
  it("pagamento insuficiente é rejeitado numa fatura-recibo", () => {
    expect(() => avaliarPagamentos(D("278"), [{ metodo: "DINHEIRO", valor: D("200") }], "FATURA_RECIBO")).toThrow(/inferior/i);
  });
  it("pagamento misto: Multicaixa exato + dinheiro", () => {
    const r = avaliarPagamentos(D("300"), [{ metodo: "MULTICAIXA", valor: D("100") }, { metodo: "DINHEIRO", valor: D("200") }], "FATURA_RECIBO");
    expect(r.troco.toFixed(2)).toBe("0.00");
    expect(r.numerarioLiquido.toFixed(2)).toBe("200.00");
  });
  it("pagamento eletrónico acima do total é rejeitado (não há troco em Multicaixa)", () => {
    expect(() => avaliarPagamentos(D("100"), [{ metodo: "MULTICAIXA", valor: D("150") }], "FATURA_RECIBO")).toThrow(AppError);
  });
  it("o troco só pode sair de dinheiro", () => {
    // 90 em dinheiro + 50 em Multicaixa para um total de 100 → excedente de 40 mas só há 90 de dinheiro (ok)
    const r = avaliarPagamentos(D("100"), [{ metodo: "DINHEIRO", valor: D("90") }, { metodo: "MULTICAIXA", valor: D("50") }], "FATURA_RECIBO");
    expect(r.troco.toFixed(2)).toBe("40.00");
    expect(() => avaliarPagamentos(D("100"), [{ metodo: "DINHEIRO", valor: D("30") }, { metodo: "TRANSFERENCIA", valor: D("100") }], "FATURA_RECIBO")).toThrow(AppError);
  });
  it("valores não positivos são rejeitados", () => {
    expect(() => avaliarPagamentos(D("100"), [{ metodo: "DINHEIRO", valor: D("0") }], "FATURA_RECIBO")).toThrow(AppError);
  });
});
