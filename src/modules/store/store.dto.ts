import { z } from "zod";
import { nifSchema } from "../../shared/labels";

// Configurações da loja/empresa (página "Configurações" do front-end).
export const configuracoesSchema = z.object({
  empresa: z
    .object({
      nome: z.string().trim().min(1).max(150),
      razaoSocial: z.string().trim().max(200),
      nif: z.union([nifSchema, z.literal("")]),
      endereco: z.string().trim().max(250),
      municipio: z.string().trim().max(100),
      provincia: z.string().trim().max(100),
      telefone: z.string().trim().max(30),
      email: z.union([z.string().email(), z.literal("")]),
    })
    .partial()
    .optional(),
  stockNegativo: z.boolean().optional(),
  // PIN do gerente: guardado só como hash Argon2id (4 a 8 dígitos).
  pinGerente: z.string().regex(/^\d{4,8}$/, "O PIN deve ter entre 4 e 8 dígitos.").optional(),
  // Preferências visuais e de impressão; o servidor não interpreta, apenas guarda (tamanho limitado).
  definicoes: z.record(z.unknown()).optional(),
});
export type ConfiguracoesDto = z.infer<typeof configuracoesSchema>;

export interface ConfiguracoesResposta {
  empresa: { nome: string; razaoSocial: string | null; nif: string | null; endereco: string | null; municipio: string | null; provincia: string | null; telefone: string | null; email: string | null; moeda: string };
  loja: { id: string; nome: string; codigo: string | null; stockNegativo: boolean; prefixoDocumento: string | null; definicoes: unknown; temPinGerente: boolean };
  aviso: string;
}
