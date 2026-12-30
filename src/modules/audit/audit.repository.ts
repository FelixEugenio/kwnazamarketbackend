import type { Prisma } from "@prisma/client";
import type { Db } from "../../infrastructure/prisma";
import { skipTake } from "../../shared/pagination";
import type { NovoRegistoAuditoriaModelo, RegistoAuditoriaModelo } from "./audit.model";

/** Acesso a dados da auditoria (registos imutáveis: só se cria e consulta). */
export class AuditRepository {
  constructor(private readonly db: Db) {}

  async criar(d: NovoRegistoAuditoriaModelo): Promise<void> {
    await this.db.auditLog.create({ data: d });
  }

  async listar(companyId: string, f: { entidade?: string; entidadeId?: string; userId?: string }, pag: { pagina: number; limite: number }): Promise<{ itens: RegistoAuditoriaModelo[]; total: number }> {
    // O filtro por empresa vem sempre da identidade autenticada, nunca do pedido.
    const where: Prisma.AuditLogWhereInput = { companyId, ...(f.entidade ? { entity: f.entidade } : {}), ...(f.entidadeId ? { entityId: f.entidadeId } : {}), ...(f.userId ? { userId: f.userId } : {}) };
    const [itens, total] = await Promise.all([this.db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, ...skipTake(pag) }), this.db.auditLog.count({ where })]);
    return { itens, total };
  }
}
