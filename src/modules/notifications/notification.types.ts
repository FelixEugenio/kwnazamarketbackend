import type { CanalNotificacao, EstadoEntrega, PrioridadeNotificacao } from "@prisma/client";

// ------------------------------------------------------------------ Prioridades
export const ORDEM_PRIORIDADE: Record<PrioridadeNotificacao, number> = { LOW: 0, NORMAL: 1, HIGH: 2, CRITICAL: 3 };

export function prioridadeAtinge(prioridade: PrioridadeNotificacao, minima: PrioridadeNotificacao): boolean {
  return ORDEM_PRIORIDADE[prioridade] >= ORDEM_PRIORIDADE[minima];
}

// ------------------------------------------------------------------ Máquina de estados das entregas
// PENDING → PROCESSING → SENT → DELIVERED
//                      ↘ FAILED (→ PENDING por retry administrativo)
// PENDING/FAILED → CANCELLED
const TRANSICOES: Record<EstadoEntrega, EstadoEntrega[]> = {
  PENDING: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["SENT", "DELIVERED", "FAILED", "PENDING", "CANCELLED"], // PENDING = nova tentativa agendada
  SENT: ["DELIVERED", "FAILED"], // o fornecedor pode reportar entrega ou devolução depois do envio
  DELIVERED: [],
  FAILED: ["PENDING", "CANCELLED"],
  CANCELLED: [],
};

// O canal interno não tem fornecedor: vai direto para DELIVERED.
const TRANSICOES_INTERNO: Partial<Record<EstadoEntrega, EstadoEntrega[]>> = { PENDING: ["DELIVERED", "CANCELLED"] };

export function transicaoValida(de: EstadoEntrega, para: EstadoEntrega, canal: CanalNotificacao = "EMAIL"): boolean {
  if (canal === "INTERNAL") return (TRANSICOES_INTERNO[de] ?? []).includes(para);
  return TRANSICOES[de].includes(para);
}

export function exigirTransicao(de: EstadoEntrega, para: EstadoEntrega, canal: CanalNotificacao): void {
  if (!transicaoValida(de, para, canal)) throw new Error(`Transição inválida de entrega (${canal}): ${de} → ${para}`);
}

// ------------------------------------------------------------------ Backoff exponencial com jitter
export interface OpcoesBackoff {
  baseMs?: number;
  maxMs?: number;
  /** Fração de aleatoriedade (0.2 = ±20%). */
  jitter?: number;
  aleatorio?: () => number;
}

/** tentativa = nº de tentativas JÁ feitas (1 após a primeira falha). */
export function calcularBackoff(tentativa: number, o: OpcoesBackoff = {}): number {
  const base = o.baseMs ?? 30_000;
  const max = o.maxMs ?? 3_600_000;
  const jitter = o.jitter ?? 0.2;
  const rnd = o.aleatorio ?? Math.random;
  const exp = Math.min(max, base * 2 ** Math.max(0, tentativa - 1));
  const variacao = exp * jitter * (rnd() * 2 - 1);
  return Math.max(1000, Math.round(exp + variacao));
}

export function atingiuLimite(tentativas: number, max: number): boolean {
  return tentativas >= max;
}

// ------------------------------------------------------------------ Telefones de Angola
/**
 * Normaliza para +244XXXXXXXXX. Aceita "923456789", "923 456 789", "+244 923456789", "00244923456789".
 * Os móveis angolanos têm 9 dígitos e começam por 9. Devolve null se for inválido.
 */
export function normalizarTelefoneAO(entrada: string): string | null {
  let d = entrada.replace(/[\s().-]/g, "");
  if (d.startsWith("00")) d = `+${d.slice(2)}`;
  if (d.startsWith("+244")) d = d.slice(4);
  else if (d.startsWith("244") && d.length === 12) d = d.slice(3);
  return /^9\d{8}$/.test(d) ? `+244${d}` : null;
}

// ------------------------------------------------------------------ Modelos (variáveis validadas)
const VAR = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function variaveisDoModelo(modelo: string): string[] {
  return [...new Set([...modelo.matchAll(VAR)].map((m) => m[1]!))];
}

export function escaparHtml(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Substitui {{variavel}}. Falta de variável é erro (evita enviar "{{nome}}" ao cliente). */
export function renderizar(modelo: string, vars: Record<string, string | number>, opcoes: { html?: boolean } = {}): string {
  return modelo.replace(VAR, (_t, nome: string) => {
    if (!(nome in vars)) throw new Error(`Variável em falta no modelo: ${nome}`);
    const v = String(vars[nome]);
    return opcoes.html ? escaparHtml(v) : v;
  });
}
