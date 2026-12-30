import { describe, expect, it } from "vitest";
import { atingiuLimite, calcularBackoff, normalizarTelefoneAO, renderizar, transicaoValida, exigirTransicao } from "../../src/modules/notifications/notification.types";
import { resolverCanais } from "../../src/modules/notifications/notification.preferences";
import { CATALOGO } from "../../src/modules/notifications/notification.catalog";

describe("telefones de Angola", () => {
  it.each(["923456789", "923 456 789", "+244 923456789", "00244923456789", "244923456789"])("normaliza %s", (t) => {
    expect(normalizarTelefoneAO(t)).toBe("+244923456789");
  });
  it.each(["123456789", "92345678", "+351912345678", "abc"])("rejeita %s", (t) => {
    expect(normalizarTelefoneAO(t)).toBeNull();
  });
});

describe("backoff exponencial com jitter", () => {
  const sem = { aleatorio: () => 0.5 };
  it("cresce de forma exponencial", () => {
    expect(calcularBackoff(2, sem)).toBe(calcularBackoff(1, sem) * 2);
    expect(calcularBackoff(3, sem)).toBe(calcularBackoff(1, sem) * 4);
  });
  it("respeita o máximo", () => {
    expect(calcularBackoff(30, { ...sem, maxMs: 60_000, jitter: 0 })).toBe(60_000);
  });
  it("o jitter varia o atraso dentro da margem", () => {
    const min = calcularBackoff(1, { aleatorio: () => 0, jitter: 0.2 });
    const max = calcularBackoff(1, { aleatorio: () => 1, jitter: 0.2 });
    expect(min).toBeLessThan(max);
  });
  it("limite de tentativas", () => {
    expect(atingiuLimite(4, 5)).toBe(false);
    expect(atingiuLimite(5, 5)).toBe(true);
  });
});

describe("estados das entregas", () => {
  it("transições válidas e inválidas", () => {
    expect(transicaoValida("PENDING", "PROCESSING")).toBe(true);
    expect(transicaoValida("SENT", "DELIVERED")).toBe(true);
    expect(transicaoValida("DELIVERED", "FAILED")).toBe(false);
    expect(transicaoValida("CANCELLED", "PENDING")).toBe(false);
    expect(transicaoValida("FAILED", "PENDING")).toBe(true);
  });
  it("o canal interno vai direto a DELIVERED", () => {
    expect(transicaoValida("PENDING", "DELIVERED", "INTERNAL")).toBe(true);
    expect(transicaoValida("PENDING", "SENT", "INTERNAL")).toBe(false);
  });
  it("exigirTransicao lança em transições inválidas", () => {
    expect(() => exigirTransicao("DELIVERED", "PENDING", "EMAIL")).toThrow();
  });
});

describe("modelos", () => {
  it("substitui variáveis e escapa HTML", () => {
    expect(renderizar("Olá {{nome}}", { nome: "<b>Ana</b>" }, { html: true })).toBe("Olá &lt;b&gt;Ana&lt;/b&gt;");
  });
  it("variável em falta é erro", () => {
    expect(() => renderizar("Olá {{nome}}", {})).toThrow(/nome/);
  });
});

describe("preferências → canais", () => {
  const destino = { temEmail: true, temTelefone: true };
  it("evento de prioridade normal só vai para o canal interno por omissão", () => {
    const def = CATALOGO["sale.voided"]!;
    expect(resolverCanais(def, "NORMAL", [], destino)).toEqual(["INTERNAL"]);
  });
  it("HIGH acrescenta email", () => {
    expect(resolverCanais(CATALOGO["stock.low"]!, "HIGH", [], destino)).toEqual(["INTERNAL", "EMAIL"]);
  });
  it("CRITICAL com modelo SMS acrescenta SMS", () => {
    expect(resolverCanais(CATALOGO["stock.out"]!, "CRITICAL", [], destino)).toEqual(["INTERNAL", "EMAIL", "SMS"]);
  });
  it("o utilizador pode desligar o email", () => {
    const prefs = [{ type: "*", channel: "EMAIL" as const, enabled: false, minPriority: "LOW" as const }];
    expect(resolverCanais(CATALOGO["stock.low"]!, "HIGH", prefs, destino)).toEqual(["INTERNAL"]);
  });
  it("o canal interno não se desliga em notificações CRÍTICAS", () => {
    const prefs = [{ type: "*", channel: "INTERNAL" as const, enabled: false, minPriority: "LOW" as const }];
    expect(resolverCanais(CATALOGO["stock.out"]!, "CRITICAL", prefs, destino)).toContain("INTERNAL");
  });
  it("eventos opt-in só chegam a quem os ativa", () => {
    const def = CATALOGO["sale.completed"]!;
    expect(resolverCanais(def, "LOW", [], destino)).toEqual([]);
    const prefs = [{ type: "sale.completed", channel: "INTERNAL" as const, enabled: true, minPriority: "LOW" as const }];
    expect(resolverCanais(def, "LOW", prefs, destino)).toEqual(["INTERNAL"]);
  });
  it("sem email/telefone nunca escolhe esses canais", () => {
    expect(resolverCanais(CATALOGO["stock.out"]!, "CRITICAL", [], { temEmail: false, temTelefone: false })).toEqual(["INTERNAL"]);
  });
});
