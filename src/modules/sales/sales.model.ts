import type { Prisma, Store } from "@prisma/client";

/** Relações necessárias para devolver um documento completo. */
export const INCLUIR_VENDA = { lines: true, payments: true } satisfies Prisma.SaleInclude;

export type VendaCompleta = Prisma.SaleGetPayload<{ include: typeof INCLUIR_VENDA }>;
export type VendaComLinhas = Prisma.SaleGetPayload<{ include: { lines: true } }>;
export type ProdutoParaVenda = Prisma.ProductGetPayload<{ include: { taxRate: true } }>;
export type LojaModelo = Store;

/** Dados prontos para gravar um documento (nomes das colunas; totais já calculados pelo servidor). */
export type NovaVendaModelo = Prisma.SaleUncheckedCreateInput;

export interface OpcoesVenda {
  /** "sync" = veio da fila offline (a mercadoria já saiu da loja). */
  origem: "online" | "sync";
  /** Resolução de conflito de preço: o gestor aceita o preço atual do servidor. */
  aceitarPrecoServidor?: boolean;
}
