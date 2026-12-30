import type { Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";

export class HealthController {
  constructor(private readonly db: PrismaClient) {}

  // Liveness: o processo está vivo.
  vivo = (_req: Request, res: Response): void => {
    res.json({ estado: "ok", tempo: new Date().toISOString() });
  };

  // Readiness: a base de dados responde.
  pronto = async (_req: Request, res: Response): Promise<void> => {
    try {
      await this.db.$queryRaw`SELECT 1`;
      res.json({ estado: "pronto" });
    } catch {
      res.status(503).json({ estado: "indisponivel" });
    }
  };
}
