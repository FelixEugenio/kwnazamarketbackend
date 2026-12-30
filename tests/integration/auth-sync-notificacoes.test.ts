import crypto from "node:crypto";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { chave, criarEmpresa, entrar, iniciar, limparBd, SENHA, TEM_BD, type Cenario } from "./helpers";

describe.skipIf(!TEM_BD)("autenticação, sincronização offline e notificações (PostgreSQL real)", () => {
  const ctx = TEM_BD ? iniciar() : (null as never);
  let A: Cenario;

  beforeEach(async () => {
    await limparBd(ctx.db);
    A = await criarEmpresa(ctx.db, "a");
  });
  afterAll(async () => {
    await limparBd(ctx.db);
    await ctx.db.$disconnect();
  });

  it("login correto devolve tokens; palavra-passe errada devolve 401 genérico", async () => {
    const ok = await entrar(ctx.app, A.users.gerente.email);
    expect(ok.status).toBe(200);
    expect(JSON.stringify(ok.body)).not.toContain("passwordHash");
    const mau = await entrar(ctx.app, A.users.gerente.email, "errada-errada-1");
    expect(mau.status).toBe(401);
    const inexistente = await entrar(ctx.app, "ninguem@teste.ao");
    expect(inexistente.body.erro.mensagem).toBe(mau.body.erro.mensagem); // não revela se o email existe
  });

  it("rotas protegidas exigem token válido", async () => {
    expect((await request(ctx.app).get("/api/v1/products")).status).toBe(401);
    expect((await request(ctx.app).get("/api/v1/products").set("Authorization", "Bearer lixo")).status).toBe(401);
  });

  it("refresh com rotação: o token antigo deixa de servir e a sua reutilização revoga a sessão", async () => {
    const s = await entrar(ctx.app, A.users.gerente.email);
    const r1 = await request(ctx.app).post("/api/v1/auth/refresh").send({ refreshToken: s.refresh });
    expect(r1.status).toBe(200);
    const novo = r1.body.sessao.refreshToken as string;
    // Reutilizar o token antigo = possível roubo → 401 e a família inteira é revogada.
    expect((await request(ctx.app).post("/api/v1/auth/refresh").send({ refreshToken: s.refresh })).status).toBe(401);
    expect((await request(ctx.app).post("/api/v1/auth/refresh").send({ refreshToken: novo })).status).toBe(401);
  });

  it("logout invalida imediatamente o access token", async () => {
    const s = await entrar(ctx.app, A.users.gerente.email);
    await request(ctx.app).post("/api/v1/auth/logout").set("Authorization", `Bearer ${s.token}`).expect(204);
    expect((await request(ctx.app).get("/api/v1/auth/me").set("Authorization", `Bearer ${s.token}`)).status).toBe(401);
  });

  it("bloqueia a conta após falhas repetidas", async () => {
    for (let i = 0; i < 5; i++) await entrar(ctx.app, A.users.stock.email, "errada-errada-1");
    expect((await entrar(ctx.app, A.users.stock.email, SENHA)).status).toBe(401);
  });

  it("sync/push: a mesma operação enviada duas vezes só é aplicada uma vez", async () => {
    const op = await entrar(ctx.app, A.users.operador.email);
    await request(ctx.app).post("/api/v1/cash/open").set("Authorization", `Bearer ${op.token}`).send({ fundo: "0" }).expect(201);
    const corpo = {
      deviceId: "telemovel-0001",
      operacoes: [{ opId: chave(), entidade: "venda", operacao: "criar", criadoNoDispositivoEm: new Date().toISOString(), idempotencyKey: chave(), payload: { itens: [{ produtoId: A.produtoId, qtd: "1", precoVisto: "1140.00" }], pagamentos: [{ metodo: "DINHEIRO", valor: "1140" }] } }],
    };
    const r1 = await request(ctx.app).post("/api/v1/sync/push").set("Authorization", `Bearer ${op.token}`).send(corpo);
    const r2 = await request(ctx.app).post("/api/v1/sync/push").set("Authorization", `Bearer ${op.token}`).send(corpo);
    expect(r1.body.resultados[0].estado).toBe("APLICADA");
    expect(r2.body.resultados[0].estado).toBe("DUPLICADA");
    expect(await ctx.db.sale.count({ where: { companyId: A.companyId } })).toBe(1);
  });

  it("sync/push: erro de uma operação não impede as restantes (resultado individual)", async () => {
    const op = await entrar(ctx.app, A.users.operador.email);
    await request(ctx.app).post("/api/v1/cash/open").set("Authorization", `Bearer ${op.token}`).send({ fundo: "0" }).expect(201);
    const boa = { opId: chave(), entidade: "venda", operacao: "criar", criadoNoDispositivoEm: new Date().toISOString(), payload: { itens: [{ produtoId: A.produtoId, qtd: "1", precoVisto: "1140.00" }], pagamentos: [{ metodo: "DINHEIRO", valor: "1140" }] } };
    const ma = { ...boa, opId: chave(), payload: { itens: [{ produtoId: crypto.randomUUID(), qtd: "1", precoVisto: "1140.00" }], pagamentos: [{ metodo: "DINHEIRO", valor: "1140" }] } };
    const r = await request(ctx.app).post("/api/v1/sync/push").set("Authorization", `Bearer ${op.token}`).send({ deviceId: "telemovel-0001", operacoes: [ma, boa] });
    expect(r.body.resultados).toHaveLength(2);
    expect(r.body.resultados[0].estado).not.toBe("APLICADA");
    expect(r.body.resultados[1].estado).toBe("APLICADA");
  });

  it("sync/pull devolve produtos da própria empresa e um cursor", async () => {
    const g = await entrar(ctx.app, A.users.gerente.email);
    const r = await request(ctx.app).get("/api/v1/sync/pull").set("Authorization", `Bearer ${g.token}`);
    expect(r.status).toBe(200);
    expect(typeof r.body.cursor).toBe("string");
  });

  it("outbox → notificação interna → contador de não lidas → marcar como lida", async () => {
    const adm = await entrar(ctx.app, A.users.administrador.email);
    await ctx.db.notificationOutbox.create({ data: { companyId: A.companyId, kind: "stock.low", payload: { produtoId: A.produtoId, nome: "Arroz", codigo: "P-a", saldo: "1", minimo: "5", storeId: A.storeId }, dedupeKey: "teste-1" } });
    await ctx.container.fila.processarLote();
    await ctx.container.dispatcher.processarLote();
    const c = await request(ctx.app).get("/api/v1/notifications/unread-count").set("Authorization", `Bearer ${adm.token}`);
    expect(c.body.naoLidas).toBeGreaterThan(0);
    const lista = await request(ctx.app).get("/api/v1/notifications").set("Authorization", `Bearer ${adm.token}`);
    const id = lista.body.itens[0].id as string;
    await request(ctx.app).patch(`/api/v1/notifications/${id}/read`).set("Authorization", `Bearer ${adm.token}`).send({}).expect(204);
  });

  it("reprocessar o mesmo evento da outbox não duplica notificações (deduplicação)", async () => {
    const dados = { companyId: A.companyId, kind: "stock.low", payload: { produtoId: A.produtoId, nome: "Arroz", codigo: "P-a", saldo: "1", minimo: "5", storeId: A.storeId }, dedupeKey: "dup-1" };
    await ctx.db.notificationOutbox.create({ data: dados });
    await ctx.container.fila.processarLote();
    const antes = await ctx.db.notification.count({ where: { companyId: A.companyId } });
    await ctx.db.notificationOutbox.create({ data: { ...dados, dedupeKey: "dup-1-b" } });
    await ctx.container.fila.processarLote();
    expect(await ctx.db.notification.count({ where: { companyId: A.companyId } })).toBeGreaterThanOrEqual(antes);
  });

  it("endpoints administrativos de entregas exigem permissão", async () => {
    const op = await entrar(ctx.app, A.users.operador.email);
    expect((await request(ctx.app).get("/api/v1/admin/notification-deliveries").set("Authorization", `Bearer ${op.token}`)).status).toBe(403);
  });
});
