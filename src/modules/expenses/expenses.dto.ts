import { z } from "zod";
import { metodoSchema } from "../../shared/labels";
import { money } from "../../shared/money";
import { paginacaoSchema } from "../../shared/pagination";
import { dinheiroSchema } from "../catalog/catalog.dto";
import type { DespesaModelo } from "./expenses.model";

const dataSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use AAAA-MM-DD.");

export const despesaSchema = z.object({
  descricao: z.string().trim().min(2).max(200),
  categoria: z.string().trim().min(2).max(80),
  valor: dinheiroSchema,
  data: dataSchema,
  metodo: metodoSchema,
  obs: z.string().trim().max(300).default(""),
  pagaPelaCaixa: z.boolean().default(false),
});
export const listarDespesasSchema = paginacaoSchema.extend({ de: dataSchema.optional(), ate: dataSchema.optional() });
/** Nome histórico. */
export const listaDespesasSchema = listarDespesasSchema;

export type CriarDespesaDto = z.infer<typeof despesaSchema>;
export type ListarDespesasDto = z.infer<typeof listarDespesasSchema>;

export interface DespesaResposta {
  id: string;
  descricao: string;
  categoria: string;
  valor: string;
  data: string;
  metodo: string;
  obs: string;
  pagaPelaCaixa: boolean;
}

export function despesaApi(e: DespesaModelo): DespesaResposta {
  return { id: e.id, descricao: e.description, categoria: e.category, valor: money(e.amount), data: e.date.toISOString().slice(0, 10), metodo: e.method, obs: e.notes, pagaPelaCaixa: e.paidFromCash };
}
