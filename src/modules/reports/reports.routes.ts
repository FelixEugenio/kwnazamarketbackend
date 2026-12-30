import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import { ReportsController } from "./reports.controller";
import type { ReportsService } from "./reports.service";

export function reportsRoutes(db: PrismaClient, s: ReportsService): Router {
  const r = Router();
  const c = new ReportsController(s);
  r.use(autenticar(db), exigirPermissao("relatorios.ver"));
  r.get("/summary", asyncHandler(c.resumo));
  r.get("/top-products", asyncHandler(c.maisVendidos));
  r.get("/sales-by-day", asyncHandler(c.vendasPorDia));
  r.get("/low-stock", asyncHandler(c.stockBaixo));
  return r;
}
