import { z } from "zod";
import { paginacaoSchema } from "../../shared/pagination";

export const listarAuditoriaSchema = paginacaoSchema.extend({
  entidade: z.string().optional(),
  entidadeId: z.string().optional(),
  userId: z.string().uuid().optional(),
});
export type ListarAuditoriaDto = z.infer<typeof listarAuditoriaSchema>;

/** Entrada a registar (os valores sensíveis são redigidos antes de gravar). */
export interface EntradaAuditoria {
  acao: string;
  entidade: string;
  entidadeId?: string | null;
  antes?: unknown;
  depois?: unknown;
}
