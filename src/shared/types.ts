import type { Papel } from "@prisma/client";

// Identidade autenticada: tenant e loja vêm SEMPRE daqui, nunca do corpo do pedido.
export interface Contexto {
  userId: string;
  companyId: string;
  storeId: string;
  papel: Papel;
  permissoes: ReadonlySet<string>;
  sessionFamilyId: string;
  correlationId: string;
  ip?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      ctx?: Contexto;
      correlationId: string;
      rawBody?: Buffer;
    }
  }
}

export function pode(ctx: Contexto, permissao: string): boolean {
  return ctx.papel === "administrador" || ctx.permissoes.has(permissao);
}
