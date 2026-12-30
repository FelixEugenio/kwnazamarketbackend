import { z } from "zod";
import { nifSchema } from "../../shared/labels";
import { paginacaoSchema } from "../../shared/pagination";
import type { ClienteModelo, FornecedorModelo } from "./parties.model";

// DTOs de clientes e fornecedores. O schema também é usado pela sincronização offline (cliente.criar).

/** Clientes e fornecedores têm os mesmos campos de entrada. */
export const parteSchema = z.object({
  nome: z.string().trim().min(2).max(160),
  nif: z.union([nifSchema, z.literal("")]).optional(),
  telefone: z.string().trim().max(30).optional(),
  email: z.union([z.string().email().max(200), z.literal("")]).optional(),
  endereco: z.string().trim().max(300).optional(),
  obs: z.string().trim().max(500).optional(),
  contacto: z.string().trim().max(120).optional(),
});
/** Nome histórico usado pelo módulo de sincronização. */
export const clienteSchema = parteSchema;

export const listarClientesSchema = paginacaoSchema.extend({ pesquisa: z.string().trim().max(80).optional() });

export type DadosParte = z.infer<typeof parteSchema>;
export type ListarClientesDto = z.infer<typeof listarClientesSchema>;

export interface ClienteResposta {
  id: string;
  nome: string;
  nif: string;
  telefone: string;
  email: string;
  endereco: string;
  obs: string;
  registadoEm: string;
  atualizadoEm: string;
}

export interface FornecedorResposta {
  id: string;
  nome: string;
  nif: string;
  telefone: string;
  email: string;
  endereco: string;
  contacto: string;
}

/** Converte o modelo da base de dados no contrato da API (nomes em português, como o front-end). */
export function clienteApi(c: ClienteModelo): ClienteResposta {
  return { id: c.id, nome: c.name, nif: c.nif, telefone: c.phone, email: c.email, endereco: c.address, obs: c.notes, registadoEm: c.createdAt.toISOString(), atualizadoEm: c.updatedAt.toISOString() };
}

export function fornecedorApi(f: FornecedorModelo): FornecedorResposta {
  return { id: f.id, nome: f.name, nif: f.nif, telefone: f.phone, email: f.email, endereco: f.address, contacto: f.contact };
}
