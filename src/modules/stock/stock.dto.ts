import { z } from "zod";
import { qty } from "../../shared/money";
import { paginacaoSchema } from "../../shared/pagination";
import type { MovimentoStockModelo } from "./stock.model";

const quantidade = z.string().regex(/^-?\d+(\.\d{1,3})?$/, "Quantidade inválida (máx. 3 casas decimais).");

export const movimentoStockSchema = z.object({
  produtoId: z.string().uuid(),
  tipo: z.enum(["ENTRADA", "SAIDA", "AJUSTE", "PERDA", "DEVOLUCAO"]),
  local: z.enum(["LOJA", "RESERVA"]).default("LOJA"),
  quantidade,
  motivo: z.string().trim().min(3, "Indique o motivo.").max(300),
});

export const transferenciaStockSchema = z.object({ produtoId: z.string().uuid(), quantidade, de: z.enum(["loja", "reserva"]), motivo: z.string().trim().max(300).default("") });

export const inventarioSchema = z.object({
  contagens: z.array(z.object({ produtoId: z.string().uuid(), contado: z.string().regex(/^\d+(\.\d{1,3})?$/) })).min(1).max(2000),
  motivo: z.string().trim().min(3).max(300),
});

export const listarMovimentosSchema = paginacaoSchema.extend({
  produtoId: z.string().uuid().optional(),
  tipo: z.enum(["ENTRADA", "SAIDA", "AJUSTE", "PERDA", "VENDA", "COMPRA", "TRANSFERENCIA", "DEVOLUCAO", "INVENTARIO"]).optional(),
});

export type MovimentoStockDto = z.infer<typeof movimentoStockSchema>;
export type TransferenciaStockDto = z.infer<typeof transferenciaStockSchema>;
export type InventarioDto = z.infer<typeof inventarioSchema>;
export type ListarMovimentosDto = z.infer<typeof listarMovimentosSchema>;

export interface SaldoResposta {
  saldo: { stockLoja: string; stockReserva: string };
}

export interface MovimentoStockResposta {
  id: string;
  data: string;
  produtoId: string;
  tipo: string;
  local: string;
  quantidade: string;
  motivo: string;
  utilizadorId: string;
  vendaId: string | null;
  compraId: string | null;
}

export function movimentoStockApi(m: MovimentoStockModelo): MovimentoStockResposta {
  return { id: m.id, data: m.occurredAt.toISOString(), produtoId: m.productId, tipo: m.type, local: m.location, quantidade: qty(m.quantity), motivo: m.reason, utilizadorId: m.userId, vendaId: m.saleId, compraId: m.purchaseId };
}
