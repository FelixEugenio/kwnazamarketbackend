import type { Category, Prisma, StockLevel, TaxRate } from "@prisma/client";

// Models do catálogo: tipos derivados do Prisma (a "forma" dos dados na base de dados).
// Ficam separados dos DTOs (forma dos dados na API) para que mudar um não obrigue a mudar o outro.

/** Relações carregadas sempre que se lê um produto para o devolver na API. */
export const INCLUIR_PRODUTO = { barcodes: true, taxRate: true } satisfies Prisma.ProductInclude;

export type ProdutoModelo = Prisma.ProductGetPayload<{ include: typeof INCLUIR_PRODUTO }>;
export type CategoriaModelo = Category;
export type TaxaModelo = TaxRate;
export type NivelStockModelo = Pick<StockLevel, "productId" | "qtyStore" | "qtyReserve">;

/** Dados já convertidos para a base de dados (nomes das colunas) — o service converte, o repository grava. */
export interface NovoProdutoModelo {
  id: string;
  companyId: string;
  code: string;
  name: string;
  categoryId: string | null;
  brand: string;
  unit: string;
  cost: string;
  price: string;
  minStock: string;
  supplierId: string | null;
  taxRateId: string;
  active: boolean;
  imageUrl: string | null;
  imagePublicId: string | null;
  barcodes: string[];
}

export type AlteracaoProdutoModelo = Partial<Omit<NovoProdutoModelo, "id" | "companyId" | "barcodes">>;
