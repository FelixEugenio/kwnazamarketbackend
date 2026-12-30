import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { erros } from "../shared/errors";
import { verificarAcesso } from "../shared/security";
import { pode } from "../shared/types";

// Cache curto das permissões por papel (evita uma consulta por pedido).
const cachePermissoes = new Map<string, { ate: number; permissoes: Set<string> }>();
const TTL_MS = 15_000;

export function limparCachePermissoes(): void {
  cachePermissoes.clear();
}

async function permissoesDoPapel(db: PrismaClient, companyId: string, papel: string): Promise<Set<string>> {
  const chave = `${companyId}:${papel}`;
  const c = cachePermissoes.get(chave);
  if (c && c.ate > Date.now()) return c.permissoes;
  const linhas = await db.rolePermission.findMany({ where: { companyId, role: papel as never }, select: { permission: true } });
  const set = new Set(linhas.map((l) => l.permission));
  cachePermissoes.set(chave, { ate: Date.now() + TTL_MS, permissoes: set });
  return set;
}

/** Valida o JWT, confirma que o utilizador continua ativo e carrega papel + permissões. */
export function autenticar(db: PrismaClient): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const cab = req.header("authorization");
      if (!cab?.startsWith("Bearer ")) throw erros.naoAutenticado();
      let payload;
      try {
        payload = verificarAcesso(cab.slice(7));
      } catch {
        throw erros.naoAutenticado("Sessão inválida ou expirada.");
      }
      const user = await db.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, companyId: true, storeId: true, role: true, active: true },
      });
      if (!user || !user.active || user.companyId !== payload.cid) throw erros.naoAutenticado("Sessão inválida ou expirada.");
      // A sessão (família do refresh) tem de continuar válida: logout revoga o acesso de imediato.
      const viva = await db.refreshToken.findFirst({
        where: { familyId: payload.fam, userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true },
      });
      if (!viva) throw erros.naoAutenticado("Sessão terminada.");
      req.ctx = {
        userId: user.id,
        companyId: user.companyId,
        storeId: user.storeId,
        papel: user.role,
        permissoes: await permissoesDoPapel(db, user.companyId, user.role),
        sessionFamilyId: payload.fam,
        correlationId: req.correlationId,
        ip: req.ip,
      };
      next();
    } catch (e) {
      next(e);
    }
  };
}

export function exigirPermissao(...ps: string[]): RequestHandler {
  return (req, _res, next) => {
    const ctx = req.ctx;
    if (!ctx) return next(erros.naoAutenticado());
    if (ps.every((p) => pode(ctx, p))) return next();
    next(erros.proibido(`Falta a permissão: ${ps.join(", ")}.`));
  };
}

export function exigirPapel(...papeis: string[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.ctx) return next(erros.naoAutenticado());
    if (papeis.includes(req.ctx.papel)) return next();
    next(erros.proibido());
  };
}

export function ctxDe(req: Request) {
  if (!req.ctx) throw erros.naoAutenticado();
  return req.ctx;
}
