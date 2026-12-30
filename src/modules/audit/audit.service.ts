import type { Prisma } from "@prisma/client";
import type { Db } from "../../infrastructure/prisma";
import { paginado } from "../../shared/pagination";
import type { Contexto } from "../../shared/types";
import type { EntradaAuditoria, ListarAuditoriaDto } from "./audit.dto";
import { AuditRepository } from "./audit.repository";

const CHAVES_SENSIVEIS = /pass|hash|token|secret|pin/i;

/** Remove segredos antes de gravar na auditoria. Converte Decimal/Date para texto. */
export function limparParaAuditoria(v: unknown, profundidade = 0): unknown {
  if (v === null || v === undefined) return v;
  if (profundidade > 5) return "[...]";
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => limparParaAuditoria(x, profundidade + 1));
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    // Decimal (decimal.js) tem toFixed e não tem prototype plano
    if (typeof (o as { toFixed?: unknown }).toFixed === "function" && "d" in o) return String(v);
    const res: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(o)) {
      res[k] = CHAVES_SENSIVEIS.test(k) ? "[REDIGIDO]" : limparParaAuditoria(val, profundidade + 1);
    }
    return res;
  }
  return v;
}

export type { EntradaAuditoria } from "./audit.dto";

/** Grava na MESMA transação da operação auditada (passe o `tx`). */
export async function auditar(db: Db, ctx: Pick<Contexto, "companyId" | "userId" | "correlationId" | "ip">, e: EntradaAuditoria): Promise<void> {
  await new AuditRepository(db).criar({
    companyId: ctx.companyId,
    userId: ctx.userId,
    action: e.acao,
    entity: e.entidade,
    entityId: e.entidadeId ?? null,
    before: e.antes === undefined ? undefined : (limparParaAuditoria(e.antes) as Prisma.InputJsonValue),
    after: e.depois === undefined ? undefined : (limparParaAuditoria(e.depois) as Prisma.InputJsonValue),
    ip: ctx.ip ?? null,
    correlationId: ctx.correlationId,
  });
}

/** Consulta dos registos de auditoria (só leitura). */
export class AuditService {
  constructor(private readonly repo: AuditRepository) {}

  async listar(ctx: Contexto, q: ListarAuditoriaDto) {
    const { itens, total } = await this.repo.listar(ctx.companyId, q, q);
    return paginado(itens, total, q);
  }
}
