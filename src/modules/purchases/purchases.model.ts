import type { EstadoCompra, Prisma, TaxRate } from "@prisma/client";

export type CompraModelo = Prisma.PurchaseGetPayload<{ include: { lines: true } }>;
export type TaxaCompraModelo = TaxRate;

export interface LinhaCompraModelo {
  productId: string;
  qty: string;
  unitCost: string;
}

/** Campos editáveis de uma compra, com os nomes das colunas (totais já calculados no servidor). */
export interface DadosCompraModelo {
  supplierId: string;
  reference: string;
  date: Date;
  discount: string;
  taxRateId: string;
  status: EstadoCompra;
  subtotal: string;
  tax: string;
  total: string;
  lines: LinhaCompraModelo[];
}
