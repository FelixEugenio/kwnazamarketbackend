import request from "supertest";
import { describe, expect, it } from "vitest";
import { criarApp } from "../../src/app";
import { criarContainer } from "../../src/container";
import { criarLogger } from "../../src/shared/logger";
import { PrismaClient } from "@prisma/client";

// Estes testes NÃO precisam de base de dados: o cliente Prisma nunca chega a ligar-se.
const db = new PrismaClient({ datasources: { db: { url: "postgresql://x:x@127.0.0.1:1/x" } } });
const app = criarApp(criarContainer(db, criarLogger("silent")));

describe("HTTP básico (sem base de dados)", () => {
  it("GET /health responde 200 e devolve correlation id", async () => {
    const r = await request(app).get("/health");
    expect(r.status).toBe(200);
    expect(r.headers["x-correlation-id"]).toBeTruthy();
  });
  it("rota inexistente devolve 404 no formato padrão", async () => {
    const r = await request(app).get("/api/v1/nao-existe");
    expect(r.status).toBe(404);
    expect(r.body.erro.correlationId).toBeTruthy();
  });
  it("sem token → 401", async () => {
    expect((await request(app).get("/api/v1/products")).status).toBe(401);
  });
  it("login com corpo inválido → 400 com detalhes por campo", async () => {
    const r = await request(app).post("/api/v1/auth/login").send({ email: "nao-e-email" });
    expect(r.status).toBe(400);
    expect(r.body.erro.codigo).toBe("PEDIDO_INVALIDO");
  });
  it("JSON inválido → 400 sem expor detalhes internos", async () => {
    const r = await request(app).post("/api/v1/auth/login").set("Content-Type", "application/json").send("{invalido");
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toMatch(/stack|node_modules/);
  });
  it("envia cabeçalhos de segurança e esconde x-powered-by", async () => {
    const r = await request(app).get("/health");
    expect(r.headers["x-powered-by"]).toBeUndefined();
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
  });
  it("CORS só autoriza origens configuradas", async () => {
    const boa = await request(app).get("/health").set("Origin", "http://localhost:3000");
    const ma = await request(app).get("/health").set("Origin", "http://malvado.example");
    expect(boa.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    expect(ma.headers["access-control-allow-origin"]).toBeUndefined();
  });
  it("documentação OpenAPI está disponível", async () => {
    const r = await request(app).get("/openapi.json");
    expect(r.status).toBe(200);
    expect(r.body.paths["/api/v1/sales"]).toBeTruthy();
    expect(r.body.paths["/api/v1/sync/push"]).toBeTruthy();
  });
});
