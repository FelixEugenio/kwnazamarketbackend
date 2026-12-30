import rateLimit, { type Options } from "express-rate-limit";
import RedisStore, { type RedisReply } from "rate-limit-redis";
import type { Redis } from "ioredis";
import { env } from "../config/env";

// Rate limiting. Com Redis, os contadores são PARTILHADOS entre todas as instâncias da API
// (sem Redis cada instância conta sozinha, o que deixa o limite efetivo multiplicado pelo nº de instâncias).
let redisAtual: Redis | null = null;

/** Chamado uma vez no arranque (criarApp) antes de as rotas serem construídas. */
export function configurarRateLimit(redis: Redis | null): void {
  redisAtual = redis;
}

function store(prefixo: string): Options["store"] | undefined {
  if (!redisAtual) return undefined; // memória (por omissão do express-rate-limit)
  const r = redisAtual;
  return new RedisStore({
    prefix: `${env().REDIS_PREFIX}:rl:${prefixo}:`,
    // `call` permite enviar qualquer comando (a lib usa scripts Lua).
    sendCommand: (...args: string[]) => r.call(args[0]!, ...args.slice(1)) as Promise<RedisReply>,
  });
}

function corpo(codigo: string, mensagem: string) {
  return { erro: { codigo, mensagem } };
}

/** Limite geral por IP, aplicado a toda a API. */
export function limiteGeral() {
  const e = env();
  return rateLimit({
    windowMs: e.RATE_LIMIT_WINDOW_MS,
    limit: e.RATE_LIMIT_MAX,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    store: store("geral"),
    // Se o Redis falhar, deixa passar o pedido (disponibilidade > limite estrito).
    passOnStoreError: true,
    message: corpo("LIMITE_PEDIDOS", "Demasiados pedidos. Tente novamente dentro de instantes."),
  });
}

/** Limite mais apertado para login/refresh (mitiga força bruta). */
export function limiteLogin() {
  const e = env();
  return rateLimit({
    windowMs: e.RATE_LIMIT_WINDOW_MS * 5,
    limit: e.RATE_LIMIT_LOGIN_MAX,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    store: store("login"),
    passOnStoreError: true,
    message: corpo("LIMITE_LOGIN", "Demasiadas tentativas de autenticação. Aguarde alguns minutos."),
  });
}

/** Limite por UTILIZADOR (não por IP) para uploads de imagens: protege a quota do Cloudinary. */
export function limiteUploads() {
  const e = env();
  return rateLimit({
    windowMs: e.RATE_LIMIT_WINDOW_MS,
    limit: e.UPLOAD_RATE_LIMIT_MAX,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    store: store("uploads"),
    passOnStoreError: true,
    // Corre depois do autenticar(): a chave é o utilizador; sem sessão cai para o IP.
    keyGenerator: (req) => req.ctx?.userId ?? req.ip ?? "desconhecido",
    message: corpo("LIMITE_UPLOADS", "Demasiados uploads de imagens. Tente novamente dentro de instantes."),
  });
}
