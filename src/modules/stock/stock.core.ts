import type { LocalStock, TipoMovStock } from "@prisma/client";
import type { Tx } from "../../infrastructure/prisma";
import { publicarEvento } from "../../infrastructure/outbox";
import { erros } from "../../shared/errors";
import { D, r3, type DecimalLike } from "../../shared/money";

// Núcleo de stock: ÚNICO ponto onde o saldo muda. Vendas, compras, sincronização e ajustes
// chamam estas funções dentro da sua própria transação (Unit of Work).

export interface EntradaMovimento {
  companyId: string;
  storeId: string;
  productId: string;
  type: TipoMovStock;
  location: LocalStock;
  /** Variação ASSINADA (positiva = entra, negativa = sai). */
  quantity: DecimalLike;
  reason?: string;
  userId: string;
  saleId?: string;
  purchaseId?: string;
  /** Se verdadeiro, permite saldo negativo (configuração da loja). */
  allowNegative: boolean;
}

/**
 * Aplica uma variação ao saldo de forma ATÓMICA e regista o movimento.
 * Para saídas sem stock negativo, a condição `gte` na própria UPDATE impede que dois pedidos
 * concorrentes vendam a mesma unidade (sem "ler depois escrever").
 */
export async function aplicarMovimento(tx: Tx, m: EntradaMovimento): Promise<{ qtyStore: string; qtyReserve: string }> {
  const delta = r3(m.quantity);
  if (delta.isZero()) throw erros.regraNegocio("A quantidade do movimento não pode ser zero.");
  // Garante que a linha de saldo existe (não altera se já existir).
  await tx.stockLevel.upsert({
    where: { storeId_productId: { storeId: m.storeId, productId: m.productId } },
    create: { companyId: m.companyId, storeId: m.storeId, productId: m.productId },
    update: {},
  });
  const campo = m.location === "LOJA" ? "qtyStore" : "qtyReserve";
  if (delta.isNegative() && !m.allowNegative) {
    const r = await tx.stockLevel.updateMany({
      where: { storeId: m.storeId, productId: m.productId, [campo]: { gte: delta.abs().toString() } },
      data: { [campo]: { increment: delta.toString() } },
    });
    if (r.count !== 1) {
      const p = await tx.product.findUnique({ where: { id: m.productId }, select: { name: true } });
      throw erros.regraNegocio(`Stock insuficiente para "${p?.name ?? m.productId}".`, { produtoId: m.productId });
    }
  } else {
    await tx.stockLevel.update({
      where: { storeId_productId: { storeId: m.storeId, productId: m.productId } },
      data: { [campo]: { increment: delta.toString() } },
    });
  }
  await tx.stockMovement.create({
    data: {
      companyId: m.companyId, storeId: m.storeId, productId: m.productId, type: m.type, location: m.location,
      quantity: delta.toString(), reason: m.reason ?? "", userId: m.userId, saleId: m.saleId, purchaseId: m.purchaseId,
    },
  });
  // O produto muda de "versão" lógica para a sincronização (o stock faz parte do que o dispositivo vê).
  await tx.product.update({ where: { id: m.productId }, data: { updatedAt: new Date() } });
  const nivel = await tx.stockLevel.findUniqueOrThrow({ where: { storeId_productId: { storeId: m.storeId, productId: m.productId } } });
  if (delta.isNegative()) await avisarStockBaixo(tx, m, nivel.qtyStore);
  return { qtyStore: nivel.qtyStore.toString(), qtyReserve: nivel.qtyReserve.toString() };
}

// Publica evento (outbox) quando o stock da loja cai para o mínimo ou a zero. Deduplicado por produto/dia.
async function avisarStockBaixo(tx: Tx, m: EntradaMovimento, qtyStore: DecimalLike): Promise<void> {
  const p = await tx.product.findUnique({ where: { id: m.productId }, select: { name: true, code: true, minStock: true } });
  if (!p) return;
  const qtd = D(qtyStore);
  const esgotado = qtd.lte(0);
  if (!esgotado && qtd.gt(D(p.minStock))) return;
  const dia = new Date().toISOString().slice(0, 10);
  await publicarEvento(tx, {
    companyId: m.companyId,
    tipo: esgotado ? "stock.out" : "stock.low",
    dedupeKey: `${esgotado ? "stock.out" : "stock.low"}:${m.storeId}:${m.productId}:${dia}`,
    payload: { storeId: m.storeId, productId: m.productId, nome: p.name, codigo: p.code, quantidade: qtd.toFixed(3), minimo: D(p.minStock).toFixed(3) },
  });
}
