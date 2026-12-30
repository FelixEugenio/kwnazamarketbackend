import { describe, expect, it } from "vitest";
import { classificarErro, limparPayload } from "../../src/modules/sync/sync.conflicts";
import { codificarCursor, decodificarCursor, proximoCursor, SOBREPOSICAO_MS } from "../../src/modules/sync/sync.cursor";
import { atrasoBackoff } from "../../src/shared/retry";
import { maquinaCompra, maquinaDocumento } from "../../src/shared/stateMachine";
import { erros, AppError } from "../../src/shared/errors";
import { metodoSchema } from "../../src/shared/labels";

describe("classificação de erros de sincronização", () => {
  it("409 é conflito (precisa de decisão humana)", () => {
    expect(classificarErro(erros.conflito("produto alterado")).estado).toBe("CONFLITO");
  });
  it("erros de validação/regra são rejeitados definitivamente", () => {
    expect(classificarErro(erros.pedidoInvalido("x")).estado).toBe("REJEITADA");
    expect(classificarErro(erros.proibido()).estado).toBe("REJEITADA");
  });
  it("erros inesperados são transitórios (o dispositivo repete)", () => {
    expect(classificarErro(new Error("boom")).estado).toBe("ERRO_TRANSITORIO");
    expect(classificarErro(new AppError(429, "LIMITE_PEDIDOS", "x")).estado).toBe("ERRO_TRANSITORIO");
  });
  it("remove o PIN do payload guardado", () => {
    expect(limparPayload({ a: 1, pinGerente: "1234" })).toEqual({ a: 1 });
  });
});

describe("cursor de sincronização", () => {
  it("sem cursor começa do zero", () => {
    expect(decodificarCursor(undefined).getTime()).toBe(0);
  });
  it("codifica e descodifica", () => {
    const d = new Date("2026-10-25T10:00:00.000Z");
    expect(decodificarCursor(codificarCursor(d)).toISOString()).toBe(d.toISOString());
  });
  it("cursor inválido é rejeitado com 400", () => {
    expect(() => decodificarCursor("lixo")).toThrow(AppError);
  });
  it("recua para tolerar transações lentas", () => {
    const agora = new Date("2026-10-25T10:00:00.000Z");
    const c = decodificarCursor(proximoCursor(agora, null));
    expect(agora.getTime() - c.getTime()).toBe(SOBREPOSICAO_MS);
  });
});

describe("backoff do outbox", () => {
  it("cresce e fica limitado", () => {
    const f = () => 1;
    expect(atrasoBackoff(1, 1000, 60_000, f)).toBe(1000);
    expect(atrasoBackoff(2, 1000, 60_000, f)).toBe(2000);
    expect(atrasoBackoff(20, 1000, 60_000, f)).toBe(60_000);
  });
});

describe("máquinas de estado", () => {
  it("documento anulado não volta atrás", () => {
    expect(maquinaDocumento.pode("PAGA", "ANULADA")).toBe(true);
    expect(maquinaDocumento.pode("ANULADA", "PAGA")).toBe(false);
    expect(() => maquinaDocumento.garantir("ANULADA", "PENDENTE")).toThrow(AppError);
  });
  it("compra recebida é final", () => {
    expect(maquinaCompra.pode("RECEBIDA", "PENDENTE")).toBe(false);
  });
});

describe("rótulos de métodos de pagamento", () => {
  it("aceita código e rótulo do front-end", () => {
    expect(metodoSchema.parse("Multicaixa Express (QR)")).toBe("MULTICAIXA_QR");
    expect(metodoSchema.parse("DINHEIRO")).toBe("DINHEIRO");
    expect(() => metodoSchema.parse("Bitcoin")).toThrow();
  });
});
