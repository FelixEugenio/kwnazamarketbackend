import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { asyncHandler } from "../../shared/http";
import { HealthController } from "./health.controller";

export function healthRoutes(db: PrismaClient): Router {
  const r = Router();
  const c = new HealthController(db);
  r.get("/health", c.vivo);
  r.get("/ready", asyncHandler(c.pronto));
  return r;
}
