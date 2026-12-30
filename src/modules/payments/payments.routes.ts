import express, { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import { PaymentsController } from "./payments.controller";
import type { PaymentsService } from "./payments.service";

export function paymentsRoutes(db: PrismaClient, s: PaymentsService): Router {
  const r = Router();
  const c = new PaymentsController(s);
  // O webhook não usa JWT (vem do fornecedor) e tem de vir ANTES do autenticar().
  r.post("/multicaixa/webhook", express.raw({ type: "application/json", limit: "100kb" }), asyncHandler(c.webhook));

  r.use(autenticar(db));
  r.post("/multicaixa/charges", exigirPermissao("caixa.gerir"), asyncHandler(c.criarCobranca));
  r.get("/multicaixa/charges/:id", asyncHandler(c.obterCobranca));
  return r;
}
