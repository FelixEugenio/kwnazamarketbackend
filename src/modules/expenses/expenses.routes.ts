import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import { ExpensesController } from "./expenses.controller";
import type { ExpensesService } from "./expenses.service";

export function expensesRoutes(db: PrismaClient, s: ExpensesService): Router {
  const r = Router();
  const c = new ExpensesController(s);
  r.use(autenticar(db), exigirPermissao("despesas.registar"));
  r.get("/", asyncHandler(c.listar));
  r.post("/", asyncHandler(c.criar));
  return r;
}
