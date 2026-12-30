import { z } from "zod";
import { PERMISSOES, telefoneAngolaSchema } from "../../shared/labels";
import { senhaSchema } from "../auth/auth.dto";
import type { UtilizadorModelo } from "./users.model";

export const papelSchema = z.enum(["administrador", "gerente", "operador", "stock"]);

export const criarUtilizadorSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  email: z.string().email().max(200),
  telefone: telefoneAngolaSchema.optional(),
  papel: papelSchema,
  password: senhaSchema,
});

export const atualizarUtilizadorSchema = z.object({
  nome: z.string().trim().min(2).max(120).optional(),
  telefone: telefoneAngolaSchema.nullable().optional(),
  papel: papelSchema.optional(),
  ativo: z.boolean().optional(),
});

export const definirPermissoesSchema = z.object({ permissoes: z.array(z.enum(PERMISSOES)) });
export const redefinirPasswordSchema = z.object({ password: senhaSchema });

export type CriarUtilizadorDto = z.infer<typeof criarUtilizadorSchema>;
export type AtualizarUtilizadorDto = z.infer<typeof atualizarUtilizadorSchema>;

export interface UtilizadorResposta {
  id: string;
  nome: string;
  email: string;
  telefone: string | null;
  papel: string;
  ativo: boolean;
  lojaId: string;
  ultimoLogin: string | null;
}

/** Nunca inclui o hash da palavra-passe nem contadores de segurança. */
export function utilizadorApi(u: UtilizadorModelo): UtilizadorResposta {
  return { id: u.id, nome: u.name, email: u.email, telefone: u.phone, papel: u.role, ativo: u.active, lojaId: u.storeId, ultimoLogin: u.lastLoginAt?.toISOString() ?? null };
}
