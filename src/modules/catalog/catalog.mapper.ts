import type { Product, ProductBarcode, StockLevel, Category, TaxRate } from "@prisma/client";
import { money, qty } from "../../shared/money";

export type ProdutoComRelacoes = Product & { barcodes: ProductBarcode[]; levels: StockLevel[]; taxRate?: TaxRate };

// Converte o modelo da base de dados no contrato da API (valores monetários sempre em texto).
export function produtoParaApi(p: ProdutoComRelacoes, storeId: string) {
  const nivel = p.levels.find((l) => l.storeId === storeId);
  const principal = p.barcodes.find((b) => b.isPrimary) ?? p.barcodes[0];
  return {
    id: p.id,
    codigo: p.code,
    nome: p.name,
    barras: principal?.barcode ?? "",
    codigosBarras: p.barcodes.map((b) => b.barcode),
    categoriaId: p.categoryId,
    marca: p.brand,
    unidade: p.unit,
    custo: money(p.cost),
    preco: money(p.price),
    stock: qty(nivel?.qtyStore ?? 0),
    stockReserva: qty(nivel?.qtyReserve ?? 0),
    stockMinimo: qty(p.minStock),
    fornecedorId: p.supplierId,
    taxaId: p.taxRateId,
    // Percentagem do imposto (incluída para o POS offline poder mostrar totais provisórios).
    taxaPct: p.taxRate ? money(p.taxRate.percentage) : undefined,
    ativo: p.active,
    imagemUrl: p.imageUrl,
    versao: p.version,
    atualizadoEm: p.updatedAt.toISOString(),
  };
}

export const categoriaParaApi = (c: Category) => ({ id: c.id, nome: c.name, cor: c.color });

export const taxaParaApi = (t: TaxRate) => ({ id: t.id, nome: t.name, percentagem: t.percentage.toString(), motivoIsencao: t.exemptionReason ?? null });
