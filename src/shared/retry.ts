// Backoff exponencial com jitter ("equal jitter"): metade do atraso é fixa e metade é aleatória.
// Evita que muitas tentativas falhadas voltem todas ao mesmo tempo (efeito "thundering herd").
export function atrasoBackoff(tentativa: number, baseMs = 5_000, maxMs = 15 * 60_000, aleatorio: () => number = Math.random): number {
  // Teto cresce 2x a cada tentativa, limitado a maxMs.
  const teto = Math.min(maxMs, baseMs * 2 ** Math.max(0, tentativa - 1));
  return Math.floor(teto / 2 + aleatorio() * (teto / 2));
}

export function proximaTentativa(tentativa: number, agora = new Date(), aleatorio: () => number = Math.random): Date {
  return new Date(agora.getTime() + atrasoBackoff(tentativa, 5_000, 15 * 60_000, aleatorio));
}
