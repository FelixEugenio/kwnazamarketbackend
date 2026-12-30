import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { _reporEnvParaTestes } from "../../src/config/env";
import { ImagensDeTeste } from "../doubles";
import { criarEmpresa, entrar, iniciar, limparBd, TEM_BD, type Cenario } from "../integration/helpers";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]);

// O limite lê-se ao construir a aplicação: definimos um valor pequeno ANTES de a criar.
describe.skipIf(!TEM_BD)("E2E — rate limit de uploads (por utilizador)", () => {
  let ctx: ReturnType<typeof iniciar>;
  let A: Cenario;

  beforeAll(async () => {
    process.env.UPLOAD_RATE_LIMIT_MAX = "2";
    _reporEnvParaTestes();
    ctx = iniciar({ imagens: new ImagensDeTeste() });
    await limparBd(ctx.db);
    A = await criarEmpresa(ctx.db, "rl");
  });
  afterAll(async () => {
    delete process.env.UPLOAD_RATE_LIMIT_MAX;
    _reporEnvParaTestes();
    await limparBd(ctx.db);
    await ctx.db.$disconnect();
  });

  it("o 3.º upload no mesmo minuto devolve 429 LIMITE_UPLOADS; criar em JSON não conta", async () => {
    const token = (await entrar(ctx.app, A.users.administrador.email)).token;
    const enviar = (n: number) => request(ctx.app).post("/api/v1/products").set("Authorization", `Bearer ${token}`).field("codigo", `R${n}`).field("nome", `Produto ${n}`).field("custo", "1").field("preco", "2").field("taxaId", A.taxId).attach("imagem", PNG, "a.png");
    expect((await enviar(1)).status).toBe(201);
    expect((await enviar(2)).status).toBe(201);
    const r = await enviar(3);
    expect(r.status).toBe(429);
    expect(r.body.erro.codigo).toBe("LIMITE_UPLOADS");
    const json = await request(ctx.app).post("/api/v1/products").set("Authorization", `Bearer ${token}`).send({ codigo: "J1", nome: "Json 1", custo: "1", preco: "2", taxaId: A.taxId });
    expect(json.status).toBe(201);
  });
});
