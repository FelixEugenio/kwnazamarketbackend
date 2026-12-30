import IORedis, { type Redis } from "ioredis";
import { env } from "../config/env";
import type { Logger } from "../shared/logger";

// Uma ligação para uso geral (cache, rate limit) e outra dedicada ao BullMQ.
// O BullMQ exige `maxRetriesPerRequest: null` nas ligações dos workers (comandos bloqueantes).

export function redisConfigurado(): boolean {
  return env().REDIS_URL.length > 0;
}

export function criarRedis(log?: Logger, opcoes: { bullmq?: boolean } = {}): Redis {
  const url = env().REDIS_URL;
  if (!url) throw new Error("REDIS_URL não está configurado.");
  const cliente = new IORedis(url, {
    // Cache e rate limit nunca devem bloquear um pedido HTTP à espera do Redis.
    maxRetriesPerRequest: opcoes.bullmq ? null : 2,
    // A fila offline tem de estar ativa: o rate-limit-redis envia um comando logo ao arrancar, antes de a ligação
    // estar pronta; sem ela o comando é rejeitado e o processo cai. O limite de tempo evita pedidos presos se o Redis cair.
    enableOfflineQueue: true,
    commandTimeout: opcoes.bullmq ? undefined : 1500,
    connectTimeout: 5000,
    lazyConnect: false,
  });
  // Sem este handler, um erro de ligação seria uma exceção não tratada que derruba o processo.
  cliente.on("error", (err) => log?.warn({ err: err.message }, "erro de ligação ao Redis"));
  return cliente;
}

/** Singleton para a API (cache + rate limit). */
let partilhado: Redis | null = null;
export function redisPartilhado(log?: Logger): Redis | null {
  if (!redisConfigurado()) return null;
  if (!partilhado) partilhado = criarRedis(log);
  return partilhado;
}

export async function fecharRedis(): Promise<void> {
  if (partilhado) {
    await partilhado.quit().catch(() => undefined);
    partilhado = null;
  }
}
