import { erros } from "../../shared/errors";

// Cursor opaco = instante do servidor (base64url). O cliente nunca o interpreta.
export function codificarCursor(t: Date): string {
  return Buffer.from(JSON.stringify({ t: t.toISOString() })).toString("base64url");
}

export function decodificarCursor(c: string | undefined): Date {
  if (!c) return new Date(0); // sem cursor = sincronização completa
  try {
    const t = new Date((JSON.parse(Buffer.from(c, "base64url").toString("utf8")) as { t: string }).t);
    if (Number.isNaN(t.getTime())) throw new Error("data");
    return t;
  } catch {
    throw erros.pedidoInvalido("Cursor de sincronização inválido.");
  }
}

/**
 * Sobreposição: o cursor devolvido recua alguns segundos. Uma transação lenta pode fazer commit
 * DEPOIS de outra mais recente; sem sobreposição o dispositivo nunca veria essa alteração.
 * O custo é reenviar alguns registos, e o upsert por id no dispositivo é idempotente.
 */
export const SOBREPOSICAO_MS = 30_000;

export function proximoCursor(agora: Date, truncadoEm: Date | null): string {
  return codificarCursor(truncadoEm ?? new Date(agora.getTime() - SOBREPOSICAO_MS));
}
