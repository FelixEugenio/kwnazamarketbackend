import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import { UsersController } from "./users.controller";
import type { UsersService } from "./users.service";

export function usersRoutes(db: PrismaClient, s: UsersService): Router {
  const r = Router();
  const c = new UsersController(s);
  // Todas as rotas exigem sessão válida e a permissão de gerir utilizadores.
  r.use(autenticar(db), exigirPermissao("utilizadores.gerir"));
  r.get("/", asyncHandler(c.listar));
  r.post("/", asyncHandler(c.criar));
  r.patch("/:id", asyncHandler(c.atualizar));
  r.post("/:id/reset-password", asyncHandler(c.redefinirPassword));
  r.get("/roles/permissions", asyncHandler(c.permissoes));
  r.put("/roles/:papel/permissions", asyncHandler(c.definirPermissoes));
  return r;
}
