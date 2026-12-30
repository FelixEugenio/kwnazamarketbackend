import { z } from "zod";

export const senhaSchema = z
  .string()
  .min(10, "A palavra-passe deve ter pelo menos 10 caracteres.")
  .max(128)
  .regex(/[A-Za-z]/, "Inclua pelo menos uma letra.")
  .regex(/\d/, "Inclua pelo menos um número.");

export const loginSchema = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(128) });
export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });
export const mudarSchema = z.object({ passwordAtual: z.string().min(1), passwordNova: senhaSchema });

export type LoginDto = z.infer<typeof loginSchema>;
export type RefreshDto = z.infer<typeof refreshSchema>;
export type MudarPasswordDto = z.infer<typeof mudarSchema>;

/** Dados do pedido que interessam à segurança/auditoria (IP, browser, correlation id). */
export interface Origem {
  ip?: string;
  userAgent?: string;
  correlationId: string;
}

export interface ParSessao {
  accessToken: string;
  refreshToken: string;
  expiraEm: string;
}

export interface UtilizadorPublico {
  id: string;
  nome: string;
  email: string;
  papel: string;
  lojaId: string;
  empresaId: string;
}

/** Utilizador na resposta de login/perfil: nunca inclui hash nem contadores de segurança. */
export function publico(u: { id: string; name: string; email: string; role: string; storeId: string; companyId: string }): UtilizadorPublico {
  return { id: u.id, nome: u.name, email: u.email, papel: u.role, lojaId: u.storeId, empresaId: u.companyId };
}
