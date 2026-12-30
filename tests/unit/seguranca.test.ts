import { describe, expect, it } from "vitest";
import { lerEnv } from "../../src/config/env";
import { limparParaAuditoria } from "../../src/modules/audit/audit.service";
import { assinarAcesso, assinaturaHmac, compararSeguro, gerarRefreshToken, hashRefresh, hashSegredo, verificarAcesso, verificarSegredo } from "../../src/shared/security";

describe("palavras-passe com Argon2id", () => {
  it("o hash não contém a palavra-passe e verifica corretamente", async () => {
    const h = await hashSegredo("Segredo#12345");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(h).not.toContain("Segredo");
    expect(await verificarSegredo(h, "Segredo#12345")).toBe(true);
    expect(await verificarSegredo(h, "errada")).toBe(false);
  });
});

describe("tokens", () => {
  it("access token é verificado e contém só identificadores", () => {
    const t = assinarAcesso({ sub: "u", cid: "c", sid: "s", fam: "f" });
    expect(verificarAcesso(t)).toMatchObject({ sub: "u", cid: "c", sid: "s", fam: "f" });
  });
  it("token adulterado é rejeitado", () => {
    const t = assinarAcesso({ sub: "u", cid: "c", sid: "s", fam: "f" });
    expect(() => verificarAcesso(t.slice(0, -2) + "xx")).toThrow();
  });
  it("refresh token só é guardado como hash", () => {
    const { token, hash } = gerarRefreshToken();
    expect(hash).toBe(hashRefresh(token));
    expect(hash).not.toBe(token);
  });
  it("comparação segura e HMAC", () => {
    expect(compararSeguro("abc", "abc")).toBe(true);
    expect(compararSeguro("abc", "abd")).toBe(false);
    expect(assinaturaHmac("corpo", "k")).toBe(assinaturaHmac("corpo", "k"));
  });
});

describe("auditoria sem segredos", () => {
  it("redige campos sensíveis", () => {
    const r = limparParaAuditoria({ nome: "Ana", passwordHash: "x", refreshToken: "y", pinGerente: "1234", aninhado: { token: "z" } }) as Record<string, unknown>;
    expect(r.nome).toBe("Ana");
    expect(r.passwordHash).toBe("[REDIGIDO]");
    expect(r.pinGerente).toBe("[REDIGIDO]");
    expect((r.aninhado as Record<string, unknown>).token).toBe("[REDIGIDO]");
  });
});

describe("configuração", () => {
  const base = { DATABASE_URL: "postgresql://x", JWT_ACCESS_SECRET: "a".repeat(40) };
  it("falha sem segredo JWT suficientemente longo", () => {
    expect(() => lerEnv({ DATABASE_URL: "x", JWT_ACCESS_SECRET: "curto" })).toThrow(/JWT_ACCESS_SECRET/);
  });
  it("aceita configuração mínima", () => {
    expect(lerEnv(base).PORT).toBe(4000);
  });
  it("produção não aceita CORS '*'", () => {
    expect(() => lerEnv({ ...base, NODE_ENV: "production", CORS_ORIGINS: "*" })).toThrow(/CORS/);
  });
  it("produção não aceita Multicaixa 'real' enquanto não estiver implementado", () => {
    expect(() => lerEnv({ ...base, NODE_ENV: "production", MULTICAIXA_MODE: "real" })).toThrow(/real/);
  });
});
