import "dotenv/config";
import { z } from "zod";

// Validação das variáveis de ambiente no arranque: se faltar algo crítico, o processo
// falha logo com uma mensagem clara (em vez de rebentar mais tarde em produção).
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),

  DATABASE_URL: z.string().min(1, "DATABASE_URL é obrigatório"),
  // Pool de ligações do Prisma POR PROCESSO (API e worker têm um pool cada). Por omissão o Prisma usa
  // nº de CPUs × 2 + 1 (por exemplo 5 num Docker com 2 CPUs), o que esgota sob carga. A soma de todos os processos
  // tem de ficar abaixo do max_connections do PostgreSQL (100 por omissão). Ignorado se o URL já tiver connection_limit.
  DB_POOL_SIZE: z.coerce.number().int().min(1).max(200).default(20),
  DB_POOL_TIMEOUT_S: z.coerce.number().int().min(1).default(20),

  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET deve ter pelo menos 32 caracteres"),
  JWT_ACCESS_TTL: z.string().default("15m"),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  LOGIN_MAX_FAILURES: z.coerce.number().int().positive().default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().positive().default(15),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  RATE_LIMIT_LOGIN_MAX: z.coerce.number().int().positive().default(10),

  SENTRY_DSN: z.string().optional().default(""),
  SENTRY_ENVIRONMENT: z.string().default("development"),
  SENTRY_RELEASE: z.string().optional().default(""),
  SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.1),

  MULTICAIXA_MODE: z.enum(["desativado", "real"]).default("desativado"),
  MULTICAIXA_ENTIDADE: z.string().default("00000"),
  MULTICAIXA_WEBHOOK_SECRET: z.string().default(""),

  EMAIL_PROVIDER: z.enum(["desativado", "http"]).default("desativado"),
  EMAIL_HTTP_URL: z.string().default(""),
  EMAIL_HTTP_TOKEN: z.string().default(""),
  EMAIL_FROM: z.string().default("no-reply@exemplo.ao"),
  SMS_PROVIDER: z.enum(["desativado", "http"]).default("desativado"),
  SMS_HTTP_URL: z.string().default(""),
  SMS_HTTP_TOKEN: z.string().default(""),
  SMS_SENDER: z.string().default("KwanzaMkt"),
  SMS_DAILY_LIMIT: z.coerce.number().int().positive().default(200),
  NOTIFICATION_WEBHOOK_SECRET: z.string().default(""),
  NOTIFICATION_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  NOTIFICATION_SEND_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  // Se uma entrega ficar em PROCESSING mais do que isto (worker caiu), volta à fila.
  NOTIFICATION_LOCK_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  CRITICAL_ESCALATION_MINUTES: z.coerce.number().int().positive().default(15),
  DAILY_SUMMARY_HOUR: z.coerce.number().int().min(0).max(23).default(21),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(2000),

  // ---- Redis: cache, rate limit e fila de emails (BullMQ). Sem REDIS_URL tudo funciona em memória/inline.
  REDIS_URL: z.string().default(""),
  REDIS_PREFIX: z.string().default("kz"),
  CACHE_ENABLED: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  REPORT_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(60),
  UPLOAD_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  // true = a API também corre o worker de notificações (sem processo separado). Ver docs/RENDER.md.
  WORKER_EMBEDDED: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  EMAIL_QUEUE_ENABLED: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  EMAIL_QUEUE_CONCURRENCY: z.coerce.number().int().positive().default(5),
  EMAIL_QUEUE_RATE_PER_SECOND: z.coerce.number().int().positive().default(10),
  // URL pública do front-end (usada nos botões dos emails).
  APP_URL: z.string().default("http://localhost:3000"),

  // ---- Imagens de produtos: "cloudinary" (envio real) ou "desativado" (o envio de imagens é recusado).
  IMAGE_STORAGE: z.enum(["desativado", "cloudinary"]).default("desativado"),
  CLOUDINARY_CLOUD_NAME: z.string().default(""),
  CLOUDINARY_API_KEY: z.string().default(""),
  CLOUDINARY_API_SECRET: z.string().default(""),
  CLOUDINARY_FOLDER: z.string().default("kwanzamarket"),
  IMAGE_MAX_MB: z.coerce.number().positive().max(20).default(5),
});

export type Env = z.infer<typeof schema>;

export function lerEnv(fonte: NodeJS.ProcessEnv = process.env): Env {
  const r = schema.safeParse(fonte);
  if (!r.success) {
    const problemas = r.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Configuração inválida:\n${problemas}`);
  }
  const env = r.data;
  if (env.NODE_ENV === "production") {
    if (env.CORS_ORIGINS.split(",").some((o) => o.trim() === "*")) {
      throw new Error("Configuração inválida: CORS_ORIGINS não pode ser '*' em produção.");
    }
    if (env.MULTICAIXA_MODE === "real") {
      throw new Error("MULTICAIXA_MODE=real ainda não está implementado: use 'desativado'.");
    }
    if (env.EMAIL_PROVIDER === "http" && (!env.EMAIL_HTTP_URL || !env.EMAIL_HTTP_TOKEN)) {
      throw new Error("EMAIL_PROVIDER=http exige EMAIL_HTTP_URL e EMAIL_HTTP_TOKEN.");
    }
    if (env.IMAGE_STORAGE === "cloudinary" && (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET)) {
      throw new Error("IMAGE_STORAGE=cloudinary exige CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY e CLOUDINARY_API_SECRET.");
    }
    if (env.SMS_PROVIDER === "http" && (!env.SMS_HTTP_URL || !env.SMS_HTTP_TOKEN)) {
      throw new Error("SMS_PROVIDER=http exige SMS_HTTP_URL e SMS_HTTP_TOKEN.");
    }
  }
  return env;
}

let cache: Env | null = null;
export function env(): Env {
  if (!cache) cache = lerEnv();
  return cache;
}

/** Só para testes: repõe o cache. */
export function _reporEnvParaTestes(): void {
  cache = null;
}
