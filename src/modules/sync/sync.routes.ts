import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import { SyncController } from "./sync.controller";
import type { SyncService } from "./sync.service";

export function syncRoutes(db: PrismaClient, s: SyncService): Router {
  const r = Router();
  const c = new SyncController(s);
  r.use(autenticar(db));
  r.post("/push", asyncHandler(c.push));
  r.get("/pull", asyncHandler(c.pull));
  r.get("/status", asyncHandler(c.estado));
  // Resolver conflitos é uma decisão de gestão: exige permissão de supervisor.
  r.get("/conflicts", exigirPermissao("vendas.cancelar"), asyncHandler(c.conflitos));
  r.post("/conflicts/:id/resolve", exigirPermissao("vendas.cancelar"), asyncHandler(c.resolver));
  return r;
}
