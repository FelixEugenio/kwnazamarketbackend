import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import { StockController } from "./stock.controller";
import type { StockService } from "./stock.service";

export function stockRoutes(db: PrismaClient, s: StockService): Router {
  const r = Router();
  const c = new StockController(s);
  r.use(autenticar(db));
  r.get("/movements", asyncHandler(c.listarMovimentos));
  r.post("/movements", exigirPermissao("produtos.editar"), asyncHandler(c.movimentar));
  r.post("/transfers", exigirPermissao("produtos.editar"), asyncHandler(c.transferir));
  r.post("/count", exigirPermissao("produtos.editar"), asyncHandler(c.inventario));
  return r;
}
