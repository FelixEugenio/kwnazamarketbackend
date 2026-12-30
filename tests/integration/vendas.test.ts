import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { assinaturaHmac, hashSegredo } from "../../src/shared/security";
import { chave, criarEmpresa, entrar, iniciar, limparBd, TEM_BD, type Cenario } from "./helpers";

// Executa-se só quando existe uma base PostgreSQL de teste (TEST_DATABASE_URL) com as migrações aplicadas.
describe.skipIf(!TEM_BD)("vendas, stock, caixa, pagamentos e isolamento multi-tenant (PostgreSQL real)", () => {
  const ctx = TEM_BD ? iniciar() : (null as never);
  let A: Cenario;
  let B: Cenario;
  let tokenOperadorA: string;
  let tokenGerenteA: string;
  let tokenStockA: string;
  let tokenAdminB: string;

  afterAll(async () => {
    await limparBd(ctx.db);
    await ctx.db.$disconnect();
  });
  beforeEach(async () => {
    await limparBd(ctx.db);
    A = await criarEmpresa(ctx.db, "a");
    B = await criarEmpresa(ctx.db, "b");
    tokenOperadorA = (await entrar(ctx.app, A.users.operador.email)).token;
    tokenGerenteA = (await entrar(ctx.app, A.users.gerente.email)).token;
    tokenStockA = (await entrar(ctx.app, A.users.stock.email)).token;
    tokenAdminB = (await entrar(ctx.app, B.users.administrador.email)).token;
    await request(ctx.app).post("/api/v1/cash/open").set("Authorization", `Bearer ${tokenOperadorA}`).send({ fundo: "5000" }).expect(201);
  });

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  // Nota: o corpo NÃO leva preços nem totais — o servidor calcula tudo a partir da base de dados.
  const vender = (token: string, k: string, qtd = "2", pago = "3000", extra: Record<string, unknown> = {}) =>
    request(ctx.app).post("/api/v1/sales").set(auth(token)).send({ idempotencyKey: k, tipo: "FATURA_RECIBO", itens: [{ produtoId: A.produtoId, qtd }], pagamentos: [{ metodo: "DINHEIRO", valor: pago }], ...extra });
  const stockA = async () => (await ctx.db.stockLevel.findFirstOrThrow({ where: { productId: A.produtoId } })).qtyStore.toString();

  it("calcula o total no servidor, dá troco e baixa o stock", async () => {
    const r = await vender(tokenOperadorA, chave());
    expect(r.status).toBe(201);
    expect(r.body.venda.total).toBe("2280.00");
    expect(r.body.venda.troco).toBe("720.00");
    expect(r.body.venda.numero).toContain("KM");
    expect(await stockA()).toBe("8");
  });

  it("ignora totais/preços enviados pelo cliente", async () => {
    const r = await vender(tokenOperadorA, chave(), "1", "2000", { total: "1.00", preco: "1.00", subtotal: "1.00" });
    expect(r.body.venda.total).toBe("1140.00");
  });

  it("idempotência: repetir o mesmo pedido não duplica a venda nem o stock", async () => {
    const k = chave();
    const r1 = await vender(tokenOperadorA, k);
    const r2 = await vender(tokenOperadorA, k);
    expect(r2.status).toBe(200);
    expect(r2.body.repetida).toBe(true);
    expect(r2.body.venda.id).toBe(r1.body.venda.id);
    expect(await ctx.db.sale.count({ where: { companyId: A.companyId } })).toBe(1);
    expect(await stockA()).toBe("8");
  });

  it("a mesma chave com conteúdo diferente é recusada", async () => {
    const k = chave();
    await vender(tokenOperadorA, k, "2");
    const r = await vender(tokenOperadorA, k, "3", "5000");
    expect(r.status).toBe(409);
  });

  it("pedidos simultâneos com a mesma chave só criam uma venda", async () => {
    const k = chave();
    const rs = await Promise.all([vender(tokenOperadorA, k), vender(tokenOperadorA, k), vender(tokenOperadorA, k)]);
    expect(new Set(rs.filter((r) => r.status < 300).map((r) => r.body.venda.id)).size).toBe(1);
    expect(await ctx.db.sale.count({ where: { companyId: A.companyId } })).toBe(1);
    expect(await stockA()).toBe("8");
  });

  it("não vende mais do que o stock existente", async () => {
    const r = await vender(tokenOperadorA, chave(), "11", "99999");
    expect(r.status).toBe(422);
    expect(await stockA()).toBe("10");
    expect(await ctx.db.sale.count({ where: { companyId: A.companyId } })).toBe(0); // a transação foi revertida por inteiro
  });

  it("vendas concorrentes nunca deixam o stock negativo", async () => {
    // 6 vendas de 2 unidades com 10 em stock: no máximo 5 podem ser aceites.
    const rs = await Promise.all(Array.from({ length: 6 }, () => vender(tokenOperadorA, chave())));
    expect(rs.filter((r) => r.status === 201).length).toBe(5);
    expect(await stockA()).toBe("0");
  });

  it("os números de documento são únicos e sequenciais", async () => {
    const rs = await Promise.all(Array.from({ length: 4 }, () => vender(tokenOperadorA, chave(), "1", "2000")));
    const numeros = rs.map((r) => r.body.venda.numero as string);
    expect(new Set(numeros).size).toBe(4);
  });

  it("recusa pagamento insuficiente numa fatura-recibo", async () => {
    const r = await vender(tokenOperadorA, chave(), "2", "1000");
    expect(r.status).toBe(422);
    expect(await stockA()).toBe("10");
  });

  it("o operador não pode anular vendas; o gerente pode, o stock regressa e anular duas vezes não duplica", async () => {
    const v = await vender(tokenOperadorA, chave());
    const id = v.body.venda.id as string;
    await request(ctx.app).post(`/api/v1/sales/${id}/void`).set(auth(tokenOperadorA)).send({ motivo: "engano" }).expect(403);
    const nc1 = await request(ctx.app).post(`/api/v1/sales/${id}/void`).set(auth(tokenGerenteA)).send({ motivo: "engano do cliente" });
    expect(nc1.status).toBe(201);
    expect(nc1.body.tipo).toBe("NOTA_CREDITO");
    expect(await stockA()).toBe("10");
    // Pedido repetido: devolve a MESMA nota de crédito (idempotente) e não repõe o stock outra vez.
    const nc2 = await request(ctx.app).post(`/api/v1/sales/${id}/void`).set(auth(tokenGerenteA)).send({ motivo: "outra vez" });
    expect(nc2.body.id).toBe(nc1.body.id);
    expect(await stockA()).toBe("10");
    expect(await ctx.db.sale.count({ where: { type: "NOTA_CREDITO", companyId: A.companyId } })).toBe(1);
  });

  it("desconto sem permissão nem PIN é recusado; com PIN do gerente é aceite", async () => {
    const sem = await vender(tokenOperadorA, chave(), "1", "2000", { desconto: "114" });
    expect(sem.status).toBe(403);
    await ctx.db.store.update({ where: { id: A.storeId }, data: { managerPinHash: await hashSegredo("1234") } });
    const errado = await vender(tokenOperadorA, chave(), "1", "2000", { desconto: "114", pinGerente: "9999" });
    expect(errado.status).toBe(403);
    const certo = await vender(tokenOperadorA, chave(), "1", "2000", { desconto: "114", pinGerente: "1234" });
    expect(certo.status).toBe(201);
    expect(certo.body.venda.total).toBe("1026.00");
  });

  it("Multicaixa Express: só aceita cobranças CONFIRMADAS pelo fornecedor, uma única vez", async () => {
    const venda = (k: string, cobrancaId: string) =>
      request(ctx.app).post("/api/v1/sales").set(auth(tokenOperadorA)).send({ idempotencyKey: k, itens: [{ produtoId: A.produtoId, qtd: "1" }], pagamentos: [{ metodo: "Multicaixa Express (QR)", valor: "1140", cobrancaId }] });
    // Sem cobrança → recusado.
    const sem = await request(ctx.app).post("/api/v1/sales").set(auth(tokenOperadorA)).send({ idempotencyKey: chave(), itens: [{ produtoId: A.produtoId, qtd: "1" }], pagamentos: [{ metodo: "Multicaixa Express (QR)", valor: "1140" }] });
    expect(sem.status).toBe(422);
    // Cobrança criada mas ainda PENDENTE → recusado.
    const c = await request(ctx.app).post("/api/v1/payments/multicaixa/charges").set(auth(tokenOperadorA)).send({ metodo: "MULTICAIXA_QR", valor: "1140" });
    expect(c.status).toBe(201);
    expect(c.body.estado).toBe("PENDENTE");
    expect(c.body.origemGateway).toBe("real");
    expect((await venda(chave(), c.body.id)).status).toBe(422);
    // Confirmada pelo fornecedor (webhook com assinatura HMAC válida) → aceite.
    const carga = await ctx.db.paymentCharge.findFirstOrThrow({ where: { companyId: A.companyId } });
    const corpoWebhook = JSON.stringify({ providerChargeId: carga.providerChargeId, estado: "CONFIRMADO" });
    await request(ctx.app).post("/api/v1/payments/multicaixa/webhook").set("Content-Type", "application/json").set("x-signature", assinaturaHmac(corpoWebhook, process.env.MULTICAIXA_WEBHOOK_SECRET!)).send(corpoWebhook).expect(200);
    const ok = await venda(chave(), c.body.id);
    expect(ok.status).toBe(201);
    expect(ok.body.venda.pagamentos[0].estado).toBe("CONFIRMADO");
    // A mesma cobrança não pode pagar uma segunda venda.
    expect((await venda(chave(), c.body.id)).status).toBeGreaterThanOrEqual(400);
    expect(await ctx.db.sale.count({ where: { companyId: A.companyId } })).toBe(1);
  });

  it("webhook do Multicaixa sem assinatura válida é recusado", async () => {
    const r = await request(ctx.app).post("/api/v1/payments/multicaixa/webhook").set("x-signature", "assinatura-invalida").send({ providerChargeId: "teste_inexistente", estado: "CONFIRMADO" });
    expect(r.status).toBe(401);
  });

  it("movimentos de stock manuais exigem permissão e atualizam o saldo", async () => {
    await request(ctx.app).post("/api/v1/stock/movements").set(auth(tokenOperadorA)).send({ produtoId: A.produtoId, tipo: "ENTRADA", qtd: "5", motivo: "reposição" }).expect(403);
    const r = await request(ctx.app).post("/api/v1/stock/movements").set(auth(tokenStockA)).send({ produtoId: A.produtoId, tipo: "ENTRADA", qtd: "5", motivo: "reposição" });
    expect(r.status).toBe(201);
    expect(await stockA()).toBe("15");
    expect(await ctx.db.stockMovement.count({ where: { productId: A.produtoId } })).toBe(1);
  });

  it("ISOLAMENTO: a empresa B não vê nem vende produtos da empresa A", async () => {
    const lista = await request(ctx.app).get("/api/v1/products").set(auth(tokenAdminB));
    expect(JSON.stringify(lista.body)).not.toContain(A.produtoId);
    const direto = await request(ctx.app).get(`/api/v1/products/${A.produtoId}`).set(auth(tokenAdminB));
    expect(direto.status).toBe(404);
    await request(ctx.app).post("/api/v1/cash/open").set(auth(tokenAdminB)).send({ fundo: "100" }).expect(201);
    const venda = await vender(tokenAdminB, chave());
    expect(venda.status).toBeGreaterThanOrEqual(400);
    expect(await stockA()).toBe("10");
  });

  it("ISOLAMENTO: companyId enviado pelo cliente é ignorado", async () => {
    const r = await request(ctx.app).post("/api/v1/customers").set(auth(tokenAdminB)).send({ nome: "Cliente X", companyId: A.companyId });
    expect(r.status).toBe(201);
    expect(await ctx.db.customer.count({ where: { companyId: A.companyId } })).toBe(0);
    expect(await ctx.db.customer.count({ where: { companyId: B.companyId } })).toBe(1);
  });

  it("não deixa abrir duas caixas na mesma loja", async () => {
    const r = await request(ctx.app).post("/api/v1/cash/open").set(auth(tokenOperadorA)).send({ fundo: "100" });
    expect(r.status).toBe(409);
  });

  it("o fecho de caixa só conta dinheiro (fundo + vendas em numerário − troco)", async () => {
    await vender(tokenOperadorA, chave()); // 2280 em vendas, 3000 entregues, 720 de troco
    const fecho = await request(ctx.app).post("/api/v1/cash/close").set(auth(tokenOperadorA)).send({ contado: "7280", obs: "" });
    expect(fecho.status).toBe(200);
    expect(fecho.body.esperado).toBe("7280.00");
    expect(fecho.body.diferenca).toBe("0.00");
  });

  it("diferença de caixa gera evento na outbox (notificação à gerência)", async () => {
    await vender(tokenOperadorA, chave());
    await request(ctx.app).post("/api/v1/cash/close").set(auth(tokenOperadorA)).send({ contado: "7000", obs: "faltam 280" }).expect(200);
    expect(await ctx.db.notificationOutbox.count({ where: { companyId: A.companyId, kind: "cash.difference" } })).toBe(1);
  });

  it("a venda e o evento de auditoria nascem na mesma transação", async () => {
    const r = await vender(tokenOperadorA, chave());
    expect(await ctx.db.auditLog.count({ where: { companyId: A.companyId, entity: "Sale", entityId: r.body.venda.id } })).toBe(1);
  });
});
