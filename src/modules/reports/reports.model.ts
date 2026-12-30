import type { Decimal } from "@prisma/client/runtime/library";

// Formas dos resultados das consultas agregadas (não correspondem a tabelas).
export interface AgregadoVendas {
  documentos: number;
  total: Decimal | null;
  imposto: Decimal | null;
  descontos: Decimal | null;
}

export interface TotalPorMetodo {
  metodo: string;
  total: Decimal | null;
}

export interface MargemBruta {
  receita: string | null;
  custo: string | null;
}

export interface LinhaMaisVendido {
  productId: string;
  name: string;
  qtd: string;
  total: string;
}

export interface LinhaVendasDia {
  dia: string;
  total: string;
  n: bigint;
}

export interface LinhaStockBaixo {
  id: string;
  name: string;
  code: string;
  q: string | null;
  minimo: string;
}
