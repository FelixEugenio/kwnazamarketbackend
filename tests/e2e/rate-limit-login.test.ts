import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { _reporEnvParaTestes } from "../../src/config/env";
import { criarApp } from "../../src/app";
import { criarContainer } from "../../src/container";
import { criarLogger } from "../../src/shared/logger";

// Não precisa de base de dados: pedidos inválidos são recusados antes de chegar à BD, mas contam para o limite.
describe("E2E — rate limit do login", () => {
  let app: ReturnType<typeof criarApp>;
  beforeAll(() => {
    process.env.RATE_LIMIT_LOGIN_MAX = "3";
    _reporEnvParaTestes();
    const db = new PrismaClient({ datasources: { db: { url: "postgresql://x:x@127.0.0.1:1/x" } } });
    app = criarApp(criarContainer(db, criarLogger("silent"), { redis: null, filaEmail: null }));
  });
  afterAll(() => {
    process.env.RATE_LIMIT_LOGIN_MAX = "100000";
    _reporEnvParaTestes();
  });

  it("depois de 3 tentativas devolve 429 LIMITE_LOGIN com cabeçalhos de limite", async () => {
    for (let i = 0; i < 3; i++) expect((await request(app).post("/api/v1/auth/login").send({ email: "x" })).status).toBe(400);
    const r = await request(app).post("/api/v1/auth/login").send({ email: "x" });
    expect(r.status).toBe(429);
    expect(r.body.erro.codigo).toBe("LIMITE_LOGIN");
    expect(r.headers["ratelimit"] ?? r.headers["ratelimit-policy"]).toBeTruthy();
  });

  it("outras rotas não são afetadas pelo limite do login", async () => {
    expect((await request(app).get("/health")).status).toBe(200);
  });
});
