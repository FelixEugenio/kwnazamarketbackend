import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import { SalesController } from "./sales.controller";
import type { SalesService } from "./sales.service";

export function salesRoutes(db: PrismaClient, s: SalesService): Router {
  const r = Router();
  const c = new SalesController(s);
  r.use(autenticar(db));
  r.get("/", asyncHandler(c.listar));
  r.get("/:id", asyncHandler(c.obter));
  r.post("/", asyncHandler(c.criar));
  r.post("/:id/receipts", asyncHandler(c.registarRecibo));
  // Anular exige permissão própria (gera nota de crédito e repõe stock).
  r.post("/:id/void", exigirPermissao("vendas.cancelar"), asyncHandler(c.anular));
  return r;
}
