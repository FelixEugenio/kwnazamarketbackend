import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar } from "../../middlewares/auth";
import { limiteLogin } from "../../middlewares/rateLimit";
import { asyncHandler } from "../../shared/http";
import { AuthController } from "./auth.controller";
import type { AuthService } from "./auth.service";

export function authRoutes(db: PrismaClient, service: AuthService): Router {
  const r = Router();
  const c = new AuthController(service);
  // Login e refresh têm um limite de pedidos mais apertado (contra força bruta).
  r.post("/login", limiteLogin(), asyncHandler(c.login));
  r.post("/refresh", limiteLogin(), asyncHandler(c.renovar));
  r.post("/logout", autenticar(db), asyncHandler(c.logout));
  r.post("/logout-all", autenticar(db), asyncHandler(c.logoutTodas));
  r.post("/change-password", autenticar(db), asyncHandler(c.alterarPalavraPasse));
  r.get("/me", autenticar(db), asyncHandler(c.eu));
  return r;
}
