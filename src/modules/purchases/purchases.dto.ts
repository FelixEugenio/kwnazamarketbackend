import { z } from "zod";
import { money, qty } from "../../shared/money";
import { paginacaoSchema } from "../../shared/pagination";
import { dinheiroSchema, quantidadeSchema } from "../catalog/catalog.dto";
import type { CompraModelo } from "./purchases.model";

export const compraSchema = z.object({
  fornecedorId: z.string().uuid(),
  referencia: z.string().trim().max(60).default(""),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use AAAA-MM-DD."),
  linhas: z.array(z.object({ produtoId: z.string().uuid(), qtd: quantidadeSchema, custo: dinheiroSchema })).min(1).max(300),
  desconto: dinheiroSchema.default("0"),
  taxaId: z.string().uuid(),
  estado: z.enum(["RASCUNHO", "PENDENTE"]).default("PENDENTE"),
});
export const listarComprasSchema = paginacaoSchema.extend({ estado: z.enum(["RASCUNHO", "PENDENTE", "RECEBIDA"]).optional() });
/** Nome histórico. */
export const listaComprasSchema = listarComprasSchema;

export type CriarCompraDto = z.infer<typeof compraSchema>;
export type ListarComprasDto = z.infer<typeof listarComprasSchema>;

export interface CompraResposta {
  id: string;
  numero: string;
  fornecedorId: string;
  referencia: string;
  data: string;
  desconto: string;
  taxaId: string;
  estado: string;
  stockAtualizado: boolean;
  subtotal: string;
  imposto: string;
  total: string;
  linhas: { produtoId: string; qtd: string; custo: string }[];
}

export function compraApi(c: CompraModelo): CompraResposta {
  return {
    id: c.id, numero: c.number, fornecedorId: c.supplierId, referencia: c.reference, data: c.date.toISOString().slice(0, 10), desconto: money(c.discount), taxaId: c.taxRateId,
    estado: c.status, stockAtualizado: c.stockUpdated, subtotal: money(c.subtotal), imposto: money(c.tax), total: money(c.total),
    linhas: c.lines.map((l) => ({ produtoId: l.productId, qtd: qty(l.qty), custo: money(l.unitCost) })),
  };
}
