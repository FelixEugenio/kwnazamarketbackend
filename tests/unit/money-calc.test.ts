import { describe, expect, it } from "vitest";
import { distribuirDesconto, totaisCompra, totaisLinhas } from "../../src/shared/calc";
import { D, money, r2, soma } from "../../src/shared/money";

describe("dinheiro com precisão decimal", () => {
  it("0.1 + 0.2 é exatamente 0.30 (sem erros de vírgula flutuante)", () => {
    expect(soma(["0.1", "0.2"]).toFixed(2)).toBe("0.30");
  });
  it("arredonda metade para cima", () => {
    expect(r2("1.005").toFixed(2)).toBe("1.01");
    expect(money("2.675")).toBe("2.68");
  });
  it("D aceita null/undefined como zero", () => {
    expect(D(null).toFixed(2)).toBe("0.00");
  });
});

describe("distribuirDesconto", () => {
  it("a soma das partes é exatamente o desconto total", () => {
    const partes = distribuirDesconto(["100", "100", "100"], "10");
    expect(soma(partes).toFixed(2)).toBe("10.00");
  });
  it("a última linha absorve o arredondamento", () => {
    const partes = distribuirDesconto(["100", "100", "100"], "10");
    expect(partes.map((p) => p.toFixed(2))).toEqual(["3.33", "3.33", "3.34"]);
  });
  it("sem desconto devolve zeros", () => {
    expect(distribuirDesconto(["50", "50"], "0").map((p) => p.toFixed(2))).toEqual(["0.00", "0.00"]);
  });
});

describe("totaisLinhas (preços com imposto incluído)", () => {
  it("14%: 1140 com imposto → incidência 1000 e imposto 140", () => {
    const t = totaisLinhas([{ preco: "1140", qtd: "1", taxaPct: "14", desconto: "0" }]);
    expect(t.total.toFixed(2)).toBe("1140.00");
    expect(t.imposto.toFixed(2)).toBe("140.00");
    expect(t.incidencia.toFixed(2)).toBe("1000.00");
  });
  it("aplica o desconto antes de separar o imposto e agrupa por taxa", () => {
    const t = totaisLinhas([
      { preco: "114", qtd: "2", taxaPct: "14", desconto: "28" },
      { preco: "50", qtd: "1", taxaPct: "0", desconto: "0" },
    ]);
    expect(t.subtotal.toFixed(2)).toBe("278.00");
    expect(t.desconto.toFixed(2)).toBe("28.00");
    expect(t.total.toFixed(2)).toBe("250.00");
    expect(t.resumoImpostos).toHaveLength(2);
    expect(t.resumoImpostos[0]!.taxaPct.toFixed(2)).toBe("0.00");
  });
  it("quantidades fracionadas (peso) são suportadas", () => {
    const t = totaisLinhas([{ preco: "1000", qtd: "0.350", taxaPct: "0", desconto: "0" }]);
    expect(t.total.toFixed(2)).toBe("350.00");
  });
});

describe("totaisCompra", () => {
  it("aplica desconto e imposto", () => {
    const t = totaisCompra([{ qtd: "10", custo: "100" }], "100", "14");
    expect(t.subtotal.toFixed(2)).toBe("1000.00");
    expect(t.imposto.toFixed(2)).toBe("126.00");
    expect(t.total.toFixed(2)).toBe("1026.00");
  });
  it("desconto superior ao subtotal não gera total negativo", () => {
    expect(totaisCompra([{ qtd: "1", custo: "10" }], "50", "14").total.toFixed(2)).toBe("0.00");
  });
});
