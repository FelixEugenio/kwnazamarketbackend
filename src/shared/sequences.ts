import type { TipoDocumento } from "@prisma/client";
import type { Tx } from "../infrastructure/prisma";
import { PREFIXO_DOC } from "./labels";

/**
 * Próximo número de documento por loja/tipo/ano. Usa INSERT … ON CONFLICT DO UPDATE numa só
 * instrução SQL: é atómico e bloqueia a linha até ao fim da transação, por isso dois pedidos
 * simultâneos nunca recebem o mesmo número (e não há "buracos" se a transação for revertida).
 */
export async function proximoNumeroDocumento(tx: Tx, storeId: string, tipo: TipoDocumento, prefixoLoja: string, quando = new Date()): Promise<{ numero: string; sequencia: number }> {
  const ano = quando.getUTCFullYear();
  const linhas = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO "DocumentSequence" (id, "storeId", type, year, last)
    VALUES (gen_random_uuid(), ${storeId}::uuid, ${tipo}::"TipoDocumento", ${ano}, 1)
    ON CONFLICT ("storeId", type, year) DO UPDATE SET last = "DocumentSequence".last + 1
    RETURNING last`;
  const seq = Number(linhas[0]!.last);
  const parte = `${PREFIXO_DOC[tipo]} ${ano}/${String(seq).padStart(6, "0")}`;
  return { numero: prefixoLoja ? `${prefixoLoja} ${parte}` : parte, sequencia: seq };
}

export async function proximoNumeroCompra(tx: Tx, storeId: string, prefixoLoja: string): Promise<string> {
  const linhas = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO "PurchaseCounter" ("storeId", last) VALUES (${storeId}::uuid, 1)
    ON CONFLICT ("storeId") DO UPDATE SET last = "PurchaseCounter".last + 1
    RETURNING last`;
  const ano = new Date().getUTCFullYear();
  const parte = `CP ${ano}/${String(Number(linhas[0]!.last)).padStart(5, "0")}`;
  return prefixoLoja ? `${prefixoLoja} ${parte}` : parte;
}
