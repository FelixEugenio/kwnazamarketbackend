import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { MemoryCache } from "../../src/infrastructure/cache";
import { ImagensDeTeste } from "../doubles";
import { criarEmpresa, entrar, iniciar, limparBd, TEM_BD, type Cenario } from "../integration/helpers";

// E2E (HTTP real contra PostgreSQL de teste): criação de produto com imagem, substituição/remoção e cache.
// A imagem usa um duplo de teste (nada é enviado ao Cloudinary); o Cloudinary real não é testado aqui.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 2)]);

describe.skipIf(!TEM_BD)("E2E — produto com imagem (duplo de teste do Cloudinary) e cache", () => {
  const imagens = new ImagensDeTeste();
  const cache = new MemoryCache();
  const ctx = TEM_BD ? iniciar({ imagens, cache }) : (null as never);
  let A: Cenario;
  let B: Cenario;
  let admin: string;
  let operador: string;
  let adminB: string;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  afterAll(async () => {
    await limparBd(ctx.db);
    await ctx.db.$disconnect();
  });
  beforeEach(async () => {
    await limparBd(ctx.db);
    imagens.enviadas.length = 0;
    imagens.apagadas.length = 0;
    A = await criarEmpresa(ctx.db, "a");
    B = await criarEmpresa(ctx.db, "b");
    admin = (await entrar(ctx.app, A.users.administrador.email)).token;
    operador = (await entrar(ctx.app, A.users.operador.email)).token;
    adminB = (await entrar(ctx.app, B.users.administrador.email)).token;
  });

  const criarComImagem = (codigo: string, buf: Buffer = PNG, nomeFicheiro = "foto.png") =>
    request(ctx.app)
      .post("/api/v1/products")
      .set(auth(admin))
      .field("codigo", codigo)
      .field("nome", `Produto ${codigo}`)
      .field("custo", "100")
      .field("preco", "250.50")
      .field("taxaId", A.taxId)
      .field("stockInicial", "7")
      .field("codigosBarras", `${codigo}00001,${codigo}00002`)
      .attach("imagem", buf, nomeFicheiro);

  it("cria o produto com imagem num só pedido (multipart)", async () => {
    const r = await criarComImagem("IMG1");
    expect(r.status).toBe(201);
    expect(r.body.imagemUrl).toMatch(/^https:\/\//);
    expect(r.body.stockLoja).toBe("7.000");
    expect(r.body.codigosBarras).toHaveLength(2);
    expect(imagens.enviadas).toHaveLength(1);
    const g = await request(ctx.app).get(`/api/v1/products/${r.body.id}`).set(auth(admin));
    expect(g.body.imagemUrl).toBe(r.body.imagemUrl);
  });

  it("continua a aceitar JSON sem imagem", async () => {
    const r = await request(ctx.app).post("/api/v1/products").set(auth(admin)).send({ codigo: "SEM", nome: "Sem imagem", custo: "10", preco: 20, taxaId: A.taxId });
    expect(r.status).toBe(201);
    expect(r.body.imagemUrl).toBeNull();
    expect(imagens.enviadas).toHaveLength(0);
  });

  it("rejeita ficheiros que não são imagens (415) e não cria o produto", async () => {
    const r = await criarComImagem("FALSO", Buffer.from("<html>não sou imagem</html>"), "falso.jpg");
    expect(r.status).toBe(415);
    expect(imagens.enviadas).toHaveLength(0);
    const lista = await request(ctx.app).get("/api/v1/products?pesquisa=FALSO").set(auth(admin));
    expect(lista.body.total).toBe(0);
  });

  it("rejeita imagens acima do limite (413)", async () => {
    const grande = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]);
    const r = await criarComImagem("GRANDE", grande);
    expect(r.status).toBe(413);
    expect(imagens.enviadas).toHaveLength(0);
  });

  it("quem não pode editar produtos recebe 403 (e nada é enviado)", async () => {
    const r = await request(ctx.app).post("/api/v1/products").set(auth(operador)).field("codigo", "X").field("nome", "X1").field("custo", "1").field("preco", "2").field("taxaId", A.taxId).attach("imagem", PNG, "a.png");
    expect(r.status).toBe(403);
    expect(imagens.enviadas).toHaveLength(0);
  });

  it("código duplicado → 409 e a imagem enviada é apagada (sem imagens órfãs)", async () => {
    expect((await criarComImagem("DUP")).status).toBe(201);
    const r = await criarComImagem("DUP", JPG, "b.jpg");
    expect(r.status).toBe(409);
    expect(imagens.enviadas).toHaveLength(2);
    expect(imagens.apagadas).toHaveLength(1);
  });

  it("PUT /products/:id/image substitui a imagem e incrementa a versão; DELETE remove", async () => {
    const criado = await request(ctx.app).post("/api/v1/products").set(auth(admin)).send({ codigo: "P2", nome: "Produto 2", custo: "10", preco: "20", taxaId: A.taxId });
    const id = criado.body.id as string;
    const put = await request(ctx.app).put(`/api/v1/products/${id}/image`).set(auth(admin)).attach("imagem", JPG, "nova.jpg");
    expect(put.status).toBe(200);
    expect(put.body.imagemUrl).toBeTruthy();
    expect(put.body.versao).toBeGreaterThan(criado.body.versao);
    const del = await request(ctx.app).delete(`/api/v1/products/${id}/image`).set(auth(admin));
    expect(del.status).toBe(200);
    expect(del.body.imagemUrl).toBeNull();
    expect(imagens.apagadas).toHaveLength(1);
    // idempotente
    expect((await request(ctx.app).delete(`/api/v1/products/${id}/image`).set(auth(admin))).status).toBe(200);
  });

  it("PUT sem ficheiro → 400", async () => {
    const criado = await request(ctx.app).post("/api/v1/products").set(auth(admin)).send({ codigo: "P3", nome: "Produto 3", custo: "10", preco: "20", taxaId: A.taxId });
    const r = await request(ctx.app).put(`/api/v1/products/${criado.body.id}/image`).set(auth(admin)).field("x", "y");
    expect(r.status).toBe(400);
  });

  it("outra empresa não consegue alterar a imagem (404, isolamento multi-tenant)", async () => {
    const criado = await request(ctx.app).post("/api/v1/products").set(auth(admin)).send({ codigo: "P4", nome: "Produto 4", custo: "10", preco: "20", taxaId: A.taxId });
    const r = await request(ctx.app).put(`/api/v1/products/${criado.body.id}/image`).set(auth(adminB)).attach("imagem", PNG, "a.png");
    expect(r.status).toBe(404);
    expect(imagens.enviadas).toHaveLength(0);
  });

  it("a lista de categorias vem da cache e é invalidada ao criar/remover", async () => {
    await request(ctx.app).post("/api/v1/categories").set(auth(admin)).send({ nome: "Bebidas" }).expect(201);
    const h0 = cache.hits;
    const l1 = await request(ctx.app).get("/api/v1/categories").set(auth(admin));
    const l2 = await request(ctx.app).get("/api/v1/categories").set(auth(admin));
    expect(l1.body).toEqual(l2.body);
    expect(cache.hits).toBe(h0 + 1);
    const nova = await request(ctx.app).post("/api/v1/categories").set(auth(admin)).send({ nome: "Snacks" }).expect(201);
    expect((await request(ctx.app).get("/api/v1/categories").set(auth(admin))).body.map((c: { nome: string }) => c.nome)).toContain("Snacks");
    await request(ctx.app).delete(`/api/v1/categories/${nova.body.id}`).set(auth(admin)).expect(204);
    expect((await request(ctx.app).get("/api/v1/categories").set(auth(admin))).body.map((c: { nome: string }) => c.nome)).not.toContain("Snacks");
  });

  it("a cache nunca mistura empresas", async () => {
    await request(ctx.app).post("/api/v1/categories").set(auth(admin)).send({ nome: "SóDaA" }).expect(201);
    await request(ctx.app).get("/api/v1/categories").set(auth(admin));
    const deB = await request(ctx.app).get("/api/v1/categories").set(auth(adminB));
    expect(deB.body.map((c: { nome: string }) => c.nome)).not.toContain("SóDaA");
  });
});
