import type { EstadoSync } from "@prisma/client";
import { AppException } from "../../exceptions";

// Regras de resolução de conflitos por entidade (documentadas em docs/PROTOCOLO_OFFLINE.md).
// Esta função traduz o erro de uma operação no estado de sincronização reportado ao dispositivo:
//  - CONFLITO: o servidor tem informação diferente e é preciso decisão humana (produto alterado, caixa fechada…);
//  - REJEITADA: a operação é inválida e nunca será aceite tal como está (validação, permissão);
//  - ERRO_TRANSITORIO: falha do servidor; o dispositivo repete com backoff.
export type ResultadoErro = { estado: Extract<EstadoSync, "CONFLITO" | "REJEITADA">; codigo: string; mensagem: string; detalhes?: unknown } | { estado: "ERRO_TRANSITORIO" };

const CODIGOS_CONFLITO = new Set(["SEM_CAIXA_ABERTA", "STOCK_INSUFICIENTE", "CONFLITO", "FATURA_ANULADA"]);

export function classificarErro(e: unknown): ResultadoErro {
  if (e instanceof AppException) {
    // Erros 5xx de AppError não existem (500 é inesperado); 409 e códigos específicos são conflitos.
    const codigoDetalhe = (e.details as { codigo?: string } | undefined)?.codigo;
    if (e.status === 409 || CODIGOS_CONFLITO.has(e.code) || (codigoDetalhe && CODIGOS_CONFLITO.has(codigoDetalhe))) {
      return { estado: "CONFLITO", codigo: codigoDetalhe ?? e.code, mensagem: e.message, detalhes: e.details };
    }
    if (e.status === 429) return { estado: "ERRO_TRANSITORIO" };
    return { estado: "REJEITADA", codigo: e.code, mensagem: e.message, detalhes: e.details };
  }
  return { estado: "ERRO_TRANSITORIO" };
}

/** Remove segredos do corpo antes de o guardar para um eventual reenvio. */
export function limparPayload(p: unknown): unknown {
  if (!p || typeof p !== "object") return p;
  const o = { ...(p as Record<string, unknown>) };
  delete o.pinGerente;
  return o;
}
