import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import { PurchasesController } from "./purchases.controller";
import type { PurchasesService } from "./purchases.service";

export function purchasesRoutes(db: PrismaClient, s: PurchasesService): Router {
  const r = Router();
  const c = new PurchasesController(s);
  r.use(autenticar(db), exigirPermissao("produtos.editar"));
  r.get("/", asyncHandler(c.listar));
  r.get("/:id", asyncHandler(c.obter));
  r.post("/", asyncHandler(c.criar));
  r.put("/:id", asyncHandler(c.atualizar));
  r.post("/:id/receive", asyncHandler(c.receber));
  return r;
}
