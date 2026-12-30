import type { AuditLog, Prisma } from "@prisma/client";

export type RegistoAuditoriaModelo = AuditLog;

export interface NovoRegistoAuditoriaModelo {
  companyId: string;
  userId: string;
  action: string;
  entity: string;
  entityId: string | null;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  ip: string | null;
  correlationId: string;
}
