import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

// Correlation id: aceita o do cliente (se for razoável) ou gera um novo; devolve-o no cabeçalho.
export function correlationId(req: Request, res: Response, next: NextFunction): void {
  const recebido = req.header("x-correlation-id");
  const id = recebido && /^[\w.-]{8,64}$/.test(recebido) ? recebido : crypto.randomUUID();
  req.correlationId = id;
  res.setHeader("x-correlation-id", id);
  next();
}
