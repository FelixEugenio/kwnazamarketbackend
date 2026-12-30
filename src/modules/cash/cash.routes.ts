import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import { CashController } from "./cash.controller";
import type { CashService } from "./cash.service";

export function cashRoutes(db: PrismaClient, s: CashService): Router {
  const r = Router();
  const c = new CashController(s);
  r.use(autenticar(db));
  // Qualquer utilizador autenticado vê o estado da caixa; as restantes operações exigem "caixa.gerir".
  r.get("/current", asyncHandler(c.atual));
  r.get("/", exigirPermissao("caixa.gerir"), asyncHandler(c.listarSessoes));
  r.get("/:id/movements", exigirPermissao("caixa.gerir"), asyncHandler(c.movimentos));
  r.post("/open", exigirPermissao("caixa.gerir"), asyncHandler(c.abrir));
  r.post("/close", exigirPermissao("caixa.gerir"), asyncHandler(c.fechar));
  r.post("/movements", exigirPermissao("caixa.gerir"), asyncHandler(c.movimentoManual));
  return r;
}
