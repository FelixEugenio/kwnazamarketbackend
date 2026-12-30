import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { FilaEmailMemoria } from "../../src/infrastructure/emailQueue";
import { criarEmpresa, entrar, iniciar, limparBd, SENHA, TEM_BD, type Cenario } from "../integration/helpers";

// E2E do fluxo completo de emails: ação HTTP → outbox → notificação → entrega → fila (background) → email.
// A fila usada é a EM MEMÓRIA (a lógica do dispatcher é a real; o BullMQ/Redis reais não são exercitados aqui).
describe.skipIf(!TEM_BD)("E2E — emails em background", () => {
  const fila = new FilaEmailMemoria();
  const ctx = TEM_BD ? iniciar({ filaEmail: fila }) : (null as never);
  let A: Cenario;
  let admin: string;
  const auth = () => ({ Authorization: `Bearer ${admin}` });

  /** Corre o que o worker faz: outbox → entregas → (fila) → envio. */
  async function correrWorker() {
    await ctx.container.fila.processarLote();
    await ctx.container.dispatcher.processarLote();
    await fila.consumirTudo();
  }

  afterAll(async () => {
    await limparBd(ctx.db);
    await ctx.db.$disconnect();
  });
  beforeEach(async () => {
    await limparBd(ctx.db);
    fila.jobs.length = 0;
    fila.falharAoEnfileirar = false;
    ctx.email.enviados.length = 0;
    fila.iniciarWorker((id) => ctx.container.dispatcher.processarSegura(id));
    A = await criarEmpresa(ctx.db, "em");
    admin = (await entrar(ctx.app, A.users.administrador.email)).token;
  });

  it("criar utilizador → email de boas-vindas enviado pela fila, nunca com a palavra-passe", async () => {
    const r = await request(ctx.app).post("/api/v1/users").set(auth()).send({ nome: "Ana Silva", email: "ana.nova@teste.ao", papel: "operador", password: "Senha#Forte123" });
    expect(r.status).toBe(201);
    await ctx.container.fila.processarLote();
    await ctx.container.dispatcher.processarLote();
    // Ainda não foi enviado: ficou na fila (background).
    expect(fila.jobs.length).toBeGreaterThanOrEqual(1);
    expect(ctx.email.enviados.filter((m) => m.para === "ana.nova@teste.ao")).toHaveLength(0);
    await fila.consumirTudo();
    const msg = ctx.email.enviados.filter((m) => m.para === "ana.nova@teste.ao");
    expect(msg).toHaveLength(1);
    expect(msg[0]!.assunto).toContain("Ana Silva");
    expect(msg[0]!.html).toContain("KwanzaMarket");
    expect(msg[0]!.html + msg[0]!.texto).not.toContain("Senha#Forte123");
    const entrega = await ctx.db.notificationDelivery.findFirst({ where: { channel: "EMAIL", destinationMasked: { not: null } } });
    expect(entrega?.status).toBe("SENT");
  });

  it("um job duplicado não envia o email duas vezes (idempotência)", async () => {
    await request(ctx.app).post("/api/v1/users").set(auth()).send({ nome: "Rui Costa", email: "rui@teste.ao", papel: "stock", password: "Senha#Forte123" }).expect(201);
    await ctx.container.fila.processarLote();
    await ctx.container.dispatcher.processarLote();
    const ids = fila.jobs.map((j) => j.entregaId);
    fila.jobs.push(...ids.map((entregaId) => ({ entregaId, tentativa: 1 })));
    await fila.consumirTudo();
    expect(ctx.email.enviados.filter((m) => m.para === "rui@teste.ao")).toHaveLength(1);
  });

  it("se a fila (Redis) falhar, o email é enviado diretamente — nada fica parado", async () => {
    fila.falharAoEnfileirar = true;
    await request(ctx.app).post("/api/v1/users").set(auth()).send({ nome: "Eva Dias", email: "eva@teste.ao", papel: "gerente", password: "Senha#Forte123" }).expect(201);
    await ctx.container.fila.processarLote();
    await ctx.container.dispatcher.processarLote();
    expect(ctx.email.enviados.filter((m) => m.para === "eva@teste.ao")).toHaveLength(1);
  });

  it("alterar a palavra-passe envia o aviso de segurança ao próprio utilizador", async () => {
    await request(ctx.app).post("/api/v1/auth/change-password").set(auth()).send({ passwordAtual: SENHA, passwordNova: "Nova#Senha12345" }).expect(204);
    await correrWorker();
    const msg = ctx.email.enviados.filter((m) => m.para === A.users.administrador.email);
    expect(msg.some((m) => /palavra-passe/i.test(m.assunto))).toBe(true);
  });

  it("bloqueio de conta por tentativas falhadas avisa o utilizador", async () => {
    for (let i = 0; i < 5; i++) await entrar(ctx.app, A.users.gerente.email, "errada-errada-1");
    await correrWorker();
    const msg = ctx.email.enviados.filter((m) => m.para === A.users.gerente.email);
    expect(msg.some((m) => /bloqueada/i.test(m.assunto))).toBe(true);
  });
});
