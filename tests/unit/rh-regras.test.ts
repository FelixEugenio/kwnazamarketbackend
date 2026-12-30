import { describe, expect, it } from "vitest";
import { PARAMETROS_PREDEFINIDOS as P, parametrosSchema } from "../../src/modules/hr/hr.parametros";
import {
  calcularInss, calcularIrt, calcularRecibo, conjuntoFeriados, diasUteis, direitoFerias, feriadosNacionais, iso, mesesTrabalhadosNoAno, pascoa, proporcaoDoMes,
  type EntradaRecibo,
} from "../../src/modules/hr/hr.rules";

const base: EntradaRecibo = {
  salarioBase: "200000.00", subAlimentacao: "0", subTransporte: "0", outrosSubsidios: "0", proporcaoMes: 1, diasFaltaDescontados: 0, horasExtraNormais: 0,
  horasExtraNormaisAcumuladasAno: 0, horasExtraDescansoFeriado: 0, pagarSubsidioFerias: false, proporcaoSubsidioNatal: 0, ajustes: [],
};

describe("IRT (tabela da Lei 14/25) e INSS", () => {
  it("até 150 000 Kz está isento", () => {
    expect(calcularIrt(100_000, P.irtEscaloes).imposto.toFixed(2)).toBe("0.00");
    expect(calcularIrt(150_000, P.irtEscaloes).imposto.toFixed(2)).toBe("0.00");
  });
  it("200 000 Kz: 12 500 + 50 000 × 16% = 20 500", () => {
    expect(calcularIrt(200_000, P.irtEscaloes).imposto.toFixed(2)).toBe("20500.00");
  });
  it("300 000 Kz: 31 250 + 100 000 × 18% = 49 250", () => {
    expect(calcularIrt(300_000, P.irtEscaloes).imposto.toFixed(2)).toBe("49250.00");
  });
  it("escalão mais alto (acima de 10 000 000)", () => {
    const r = calcularIrt(12_000_000, P.irtEscaloes);
    expect(r.escalao).toBe(P.irtEscaloes.length);
    expect(r.imposto.toFixed(2)).toBe("2842250.00");
  });
  it("INSS: 3% trabalhador e 8% empresa", () => {
    expect(calcularInss(200_000, 3).toFixed(2)).toBe("6000.00");
    expect(calcularInss(200_000, 8).toFixed(2)).toBe("16000.00");
  });
});

describe("calendário e férias", () => {
  it("Páscoa 2026 é 5 de Abril; Carnaval e Sexta-feira Santa derivam dela", () => {
    expect(iso(pascoa(2026))).toBe("2026-04-05");
    const f = feriadosNacionais(2026);
    expect(f.find((x) => x.nome === "Carnaval")?.data).toBe("2026-02-17");
    expect(f.find((x) => x.nome === "Sexta-feira Santa")?.data).toBe("2026-04-03");
    expect(f).toHaveLength(11);
  });
  it("dias úteis excluem fins de semana e feriados", () => {
    expect(diasUteis("2026-04-01", "2026-04-07", conjuntoFeriados("2026-04-01", "2026-04-07"))).toBe(4);
  });
  it("direito a férias: ano completo e ano de admissão (2 dias por mês completo)", () => {
    expect(direitoFerias(2026, "2024-05-10", P)).toBe(22);
    expect(direitoFerias(2026, "2026-03-15", P)).toBe(18);
    expect(direitoFerias(2026, "2026-03-01", P)).toBe(20);
    expect(direitoFerias(2026, "2026-01-01", P)).toBe(22);
    expect(direitoFerias(2026, "2027-01-01", P)).toBe(0);
    expect(direitoFerias(2026, "2024-05-10", P, 3)).toBe(25);
  });
  it("proporção do mês na admissão e meses trabalhados", () => {
    expect(proporcaoDoMes(2026, 3, "2026-03-16", null)).toBeCloseTo(16 / 30, 6);
    expect(proporcaoDoMes(2026, 3, "2025-01-01", null)).toBe(1);
    expect(proporcaoDoMes(2026, 3, "2025-01-01", "2026-02-10")).toBe(0);
    expect(mesesTrabalhadosNoAno(2026, 12, "2026-07-10")).toBe(5);
    expect(mesesTrabalhadosNoAno(2026, 12, "2020-01-01")).toBe(12);
  });
});

describe("recibo de vencimento", () => {
  it("salário simples de 200 000 Kz", () => {
    const r = calcularRecibo(base, P);
    expect(r.inssTrabalhador).toBe("6000.00");
    expect(r.materiaColetavel).toBe("194000.00");
    expect(r.irt).toBe("19540.00");
    expect(r.liquido).toBe("174460.00");
    expect(r.inssEmpresa).toBe("16000.00");
    expect(r.custoEmpresa).toBe("216000.00");
  });
  it("alimentação acima de 30 000 Kz: só o excesso é tributável", () => {
    const r = calcularRecibo({ ...base, subAlimentacao: "40000" }, P);
    expect(r.baseTributavel).toBe("210000.00");
    expect(r.irt).toBe("31916.00");
    expect(r.remuneracaoBruta).toBe("240000.00");
    expect(r.liquido).toBe("201784.00");
  });
  it("faltas descontam salário ÷ 30 por dia e reduzem a base tributável", () => {
    const r = calcularRecibo({ ...base, salarioBase: "300000", diasFaltaDescontados: 2 }, P);
    expect(r.baseTributavel).toBe("280000.00");
    expect(r.irt).toBe("44138.00");
    expect(r.totalDescontos).toBe("72538.00");
    expect(r.liquido).toBe("227462.00");
  });
  it("trabalho suplementar: primeira faixa com +50%", () => {
    const r = calcularRecibo({ ...base, salarioBase: "440000", horasExtraNormais: 10 }, P);
    const linha = r.linhas.find((l) => l.codigo === "HE")!;
    expect(Number(linha.valor)).toBeCloseTo((440000 * 12 * 10 * 1.5) / (52 * 44), 1);
  });
  it("subsídios de férias e de Natal: 50% do salário base", () => {
    const r = calcularRecibo({ ...base, pagarSubsidioFerias: true, proporcaoSubsidioNatal: 1 }, P);
    expect(r.linhas.find((l) => l.codigo === "SF")?.valor).toBe("100000.00");
    expect(r.linhas.find((l) => l.codigo === "SN")?.valor).toBe("100000.00");
  });
  it("descontos livres (adiantamentos) não mudam a base do imposto", () => {
    const r = calcularRecibo({ ...base, ajustes: [{ tipo: "DESCONTO", descricao: "Adiantamento", valor: "10000", tributavel: false }] }, P);
    expect(r.irt).toBe("19540.00");
    expect(r.liquido).toBe("164460.00");
  });
  it("avisa quando o líquido fica negativo", () => {
    const r = calcularRecibo({ ...base, ajustes: [{ tipo: "DESCONTO", descricao: "Dívida", valor: "500000", tributavel: false }] }, P);
    expect(r.avisos.join(" ")).toMatch(/negativo/);
  });
});

describe("validação dos parâmetros", () => {
  it("o primeiro escalão tem de começar em 0 e a ordem tem de ser crescente", () => {
    expect(parametrosSchema.safeParse({ irtEscaloes: [{ de: 10, parcelaFixa: 0, taxa: 0 }] }).success).toBe(false);
    expect(parametrosSchema.safeParse({ irtEscaloes: [{ de: 0, parcelaFixa: 0, taxa: 0 }, { de: 100, parcelaFixa: 0, taxa: 10 }, { de: 50, parcelaFixa: 0, taxa: 12 }] }).success).toBe(false);
    expect(parametrosSchema.safeParse({ inssTrabalhadorPct: 5 }).success).toBe(true);
  });
});
