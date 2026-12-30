import { z } from "zod";

export const periodoSchema = z.object({
  de: z.string().datetime({ offset: true }),
  ate: z.string().datetime({ offset: true }),
});
export type PeriodoDto = z.infer<typeof periodoSchema>;

export interface ResumoResposta {
  periodo: { de: string; ate: string };
  documentos: number;
  totalVendido: string;
  imposto: string;
  descontos: string;
  /** Margem BRUTA estimada (receita sem imposto − custo registado). NÃO é lucro líquido. */
  margemBrutaEstimada: string;
  porMetodoPagamento: { metodo: string; total: string }[];
  despesas: string;
  comprasRecebidas: string;
}

export interface MaisVendidoResposta {
  produtoId: string;
  nome: string;
  quantidade: string;
  total: string;
}

export interface VendasDiaResposta {
  dia: string;
  total: string;
  documentos: number;
}

export interface StockBaixoResposta {
  produtoId: string;
  nome: string;
  codigo: string;
  stock: string;
  stockMinimo: string;
  esgotado: boolean;
}
