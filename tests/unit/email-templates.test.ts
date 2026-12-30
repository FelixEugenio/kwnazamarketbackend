import { beforeAll, describe, expect, it } from "vitest";
import { montarEmail, DESENHOS_EMAIL } from "../../src/modules/notifications/email/email.design";
import { renderizarLayout, urlSegura } from "../../src/modules/notifications/email/email.layout";
import { CATALOGO } from "../../src/modules/notifications/notification.catalog";
import { renderizar } from "../../src/modules/notifications/notification.types";
import { _reporEnvParaTestes } from "../../src/config/env";

const VARS = {
  nome: "Arroz 1kg", codigo: "ARZ001", saldo: "3", minimo: "10", numero: "FR 2026/1", total: "12500.00", notaCredito: "NC 2026/1", fundo: "5000.00", diferenca: "-500.00",
  metodo: "Multicaixa", vendaNumero: "FR 2026/1", motivo: "cancelado", dispositivo: "Caixa 1", canal: "EMAIL", erro: "timeout", descricao: "Alerta", papel: "gerente",
  data: "28/10/2026", vendas: 3, despesas: "100.00", titulo: "Aviso", mensagem: "Olá", empresa: "Mercado Sol", email: "a@b.ao", quando: "28/10/2026 20:15", minutos: 15,
};

beforeAll(() => {
  process.env.APP_URL = "https://app.exemplo.ao/";
  _reporEnvParaTestes();
});

describe("templates de email — todos os tipos do catálogo", () => {
  it("cada tipo do catálogo tem desenho próprio", () => {
    for (const tipo of Object.keys(CATALOGO)) expect(DESENHOS_EMAIL[tipo], `falta desenho para ${tipo}`).toBeTruthy();
  });

  it.each(Object.values(CATALOGO).map((d) => [d.tipo, d] as const))("%s: HTML completo, sem variáveis por substituir e com versão em texto", (_t, def) => {
    const titulo = renderizar(def.titulo, VARS);
    const corpo = renderizar(def.corpo, VARS);
    const { html, texto } = montarEmail({ tipo: def.tipo, titulo, corpo, vars: VARS, rota: def.rota });
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("KwanzaMarket");
    expect(html).not.toMatch(/\{\{|undefined|\[object/);
    expect(texto.length).toBeGreaterThan(20);
    expect(texto).not.toMatch(/<[a-z]+/i);
  });

  it("o botão usa APP_URL sem barras duplicadas", () => {
    const { html } = montarEmail({ tipo: "stock.low", titulo: "t", corpo: "c", vars: VARS, rota: "/stock" });
    expect(html).toContain('href="https://app.exemplo.ao/stock"');
  });

  it("emails de conta apontam para /login e não mostram 'gerir preferências' (não se podem desligar)", () => {
    const { html } = montarEmail({ tipo: "user.invited", titulo: "t", corpo: "c", vars: VARS, rota: "/login" });
    expect(html).toContain("https://app.exemplo.ao/login");
    expect(html).not.toContain("Gerir preferências");
    expect(montarEmail({ tipo: "stock.low", titulo: "t", corpo: "c", vars: VARS, rota: "/stock" }).html).toContain("Gerir preferências");
  });

  it("nunca inclui palavras-passe no email de boas-vindas", () => {
    const { html, texto } = montarEmail({ tipo: "user.invited", titulo: "t", corpo: "c", vars: { ...VARS, password: "segredo123" }, rota: "/login" });
    expect(html + texto).not.toContain("segredo123");
  });

  it("escapa HTML em título, parágrafos e detalhes (sem injeção)", () => {
    const mau = '<script>alert(1)</script>"><img src=x onerror=alert(1)>';
    const { html } = montarEmail({ tipo: "stock.low", titulo: mau, corpo: mau, vars: { ...VARS, nome: mau }, rota: "/stock" });
    expect(html).not.toContain("<script>");
    expect(html).not.toMatch(/<img src=x/);
    expect(html).toContain("&lt;script&gt;");
  });

  it("detalhes sem variável correspondente são omitidos (sem linhas vazias)", () => {
    const { html } = montarEmail({ tipo: "daily.summary", titulo: "t", corpo: "c", vars: { data: "hoje" }, rota: "/relatorios" });
    expect(html).toContain("hoje");
    expect(html).not.toContain("Despesas");
  });

  it("tipo desconhecido usa o desenho por omissão", () => {
    const { html } = montarEmail({ tipo: "tipo.novo", titulo: "Olá", corpo: "Corpo", vars: {} });
    expect(html).toContain("Olá");
  });
});

describe("layout de email", () => {
  it("urlSegura só aceita http(s)", () => {
    expect(urlSegura("https://x.ao/a")).toBe("https://x.ao/a");
    expect(urlSegura("javascript:alert(1)")).toBeNull();
    expect(urlSegura("data:text/html,x")).toBeNull();
    expect(urlSegura("não é url")).toBeNull();
  });

  it("não gera botão para URLs inseguras", () => {
    const { html } = renderizarLayout({ preheader: "p", etiqueta: "x", tom: "info", titulo: "t", paragrafos: ["a"], cta: { texto: "Abrir", url: "javascript:alert(1)" } });
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain(">Abrir<");
  });

  it("inclui suporte a modo escuro e pré-visualização", () => {
    const { html } = renderizarLayout({ preheader: "Resumo para a caixa de entrada", etiqueta: "x", tom: "info", titulo: "t", paragrafos: ["a"] });
    expect(html).toContain("prefers-color-scheme:dark");
    expect(html).toContain("Resumo para a caixa de entrada");
  });
});
