import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import { StoreController } from "./store.controller";
import { StoreService } from "./store.service";

export function storeRoutes(db: PrismaClient): Router {
  const r = Router();
  const c = new StoreController(new StoreService(db));
  r.get("/", autenticar(db), asyncHandler(c.obter));
  r.put("/", autenticar(db), exigirPermissao("configuracoes.aceder"), asyncHandler(c.atualizar));
  return r;
}
