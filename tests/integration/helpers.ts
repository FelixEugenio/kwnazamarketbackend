import crypto from "node:crypto";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { criarApp } from "../../src/app";
import { criarContainer, type Substituicoes } from "../../src/container";
import { criarLogger } from "../../src/shared/logger";
import { hashSegredo } from "../../src/shared/security";
import { PERMISSOES_PREDEFINIDAS } from "../../src/shared/labels";
import { limparCachePermissoes } from "../../src/middlewares/auth";
import { EmailDeTeste, GatewayDeTeste, ImagensDeTeste, SmsDeTeste } from "../doubles";

// Testes de integração: exigem um PostgreSQL REAL e vazio/descartável.
// Defina TEST_DATABASE_URL (ex.: a base criada pelo docker-compose) e execute as migrações antes.
export const TEM_BD = !!process.env.TEST_DATABASE_URL;
export const SENHA = "Teste#12345abc";

export function iniciar(sub: Substituicoes = {}) {
  const db = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } });
  const email = new EmailDeTeste();
  const sms = new SmsDeTeste();
  // Por omissão: sem Redis (cache em memória), duplos de teste para email/SMS/imagens/gateway e emails enviados diretamente.
  const container = criarContainer(db, criarLogger("silent"), { email, sms, redis: null, filaEmail: null, imagens: new ImagensDeTeste(), gateway: new GatewayDeTeste(), ...sub });
  const app = criarApp(container);
  return { db, app, container, email, sms };
}

export async function limparBd(db: PrismaClient) {
  // Ordem pensada para respeitar chaves estrangeiras.
  const tabelas = ["NotificationAuditLog", "NotificationDelivery", "NotificationRecipient", "Notification", "NotificationOutbox", "NotificationPreference", "SyncOperation", "AuditLog", "CashMovement", "Payment", "SaleLine", "Sale", "CashSession", "StockMovement", "StockLevel", "PurchaseLine", "Purchase", "Expense", "ProductBarcode", "Product", "TaxRate", "Category", "Supplier", "Customer", "RefreshToken", "RolePermission", "User", "Store", "Company", "DocumentSequence", "PurchaseCounter"];
  for (const t of tabelas) await db.$executeRawUnsafe(`DELETE FROM "${t}"`);
  limparCachePermissoes();
}

export interface Cenario {
  companyId: string;
  storeId: string;
  taxId: string;
  produtoId: string;
  users: Record<"administrador" | "gerente" | "operador" | "stock", { id: string; email: string }>;
}

/** Cria uma empresa completa e independente (para testar o isolamento entre empresas). */
export async function criarEmpresa(db: PrismaClient, sufixo: string, stockInicial = "10"): Promise<Cenario> {
  const company = await db.company.create({ data: { name: `Empresa ${sufixo}` } });
  const store = await db.store.create({ data: { companyId: company.id, name: "Loja", code: "L1" } });
  const hash = await hashSegredo(SENHA);
  const users = {} as Cenario["users"];
  for (const papel of ["administrador", "gerente", "operador", "stock"] as const) {
    const u = await db.user.create({ data: { companyId: company.id, storeId: store.id, name: papel, email: `${papel}.${sufixo}@teste.ao`, passwordHash: hash, role: papel } });
    users[papel] = { id: u.id, email: u.email };
  }
  for (const [role, ps] of Object.entries(PERMISSOES_PREDEFINIDAS)) {
    if (role === "administrador") continue;
    await db.rolePermission.createMany({ data: ps.map((permission) => ({ companyId: company.id, role: role as never, permission })) });
  }
  const tax = await db.taxRate.create({ data: { companyId: company.id, name: "IVA 14%", percentage: "14" } });
  const produto = await db.product.create({ data: { companyId: company.id, code: `P-${sufixo}`, name: "Arroz 1kg", cost: "500", price: "1140", taxRateId: tax.id } });
  await db.stockLevel.create({ data: { companyId: company.id, storeId: store.id, productId: produto.id, qtyStore: stockInicial } });
  return { companyId: company.id, storeId: store.id, taxId: tax.id, produtoId: produto.id, users };
}

export async function entrar(app: import("express").Express, email: string, password = SENHA) {
  const r = await request(app).post("/api/v1/auth/login").send({ email, password });
  return { status: r.status, body: r.body, token: r.body?.sessao?.accessToken as string, refresh: r.body?.sessao?.refreshToken as string };
}

export const chave = () => `chave-${crypto.randomUUID()}`;
