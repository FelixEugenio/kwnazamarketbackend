import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import { AuditController } from "./audit.controller";
import type { AuditService } from "./audit.service";

// Rotas: só definem caminho, middlewares (sessão + permissões) e o controller que trata o pedido.
export function auditRoutes(db: PrismaClient, s: AuditService): Router {
  const r = Router();
  const c = new AuditController(s);
  r.use(autenticar(db));
  r.get("/", exigirPermissao("configuracoes.aceder"), asyncHandler(c.listar));
  return r;
}
