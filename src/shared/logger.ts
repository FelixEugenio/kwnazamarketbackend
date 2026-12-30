import pino from "pino";
import { env } from "../config/env";

// Logs estruturados (JSON). Os campos sensíveis são REDIGIDOS antes de saírem do processo.
const CAMINHOS_SENSIVEIS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-api-key"]',
  "res.headers['set-cookie']",
  "*.password",
  "*.passwordHash",
  "*.refreshToken",
  "*.accessToken",
  "*.token",
  "*.pin",
  "*.pinGerente",
  "*.managerPin",
  "*.secret",
  "*.email",
  "*.phone",
  "*.nif",
];

function temPinoPretty(): boolean {
  try {
    require.resolve("pino-pretty");
    return true;
  } catch {
    return false;
  }
}

export function criarLogger(nivel?: string) {
  const e = env();
  return pino({
    level: nivel ?? (e.NODE_ENV === "test" ? "silent" : e.LOG_LEVEL),
    redact: { paths: CAMINHOS_SENSIVEIS, censor: "[REDIGIDO]" },
    base: { service: "kwanzamarket-api", env: e.NODE_ENV },
    timestamp: pino.stdTimeFunctions.isoTime,
    // Formato legível só se pedido (LOG_PRETTY=true), em desenvolvimento E se o pino-pretty estiver instalado (é devDependency:
    // na imagem Docker não existe, e aí os logs saem em JSON, que é o formato certo para servidores).
    ...(e.NODE_ENV === "development" && process.env.LOG_PRETTY === "true" && temPinoPretty() ? { transport: { target: "pino-pretty", options: { colorize: true } } } : {}),
  });
}

export const logger = criarLogger();
export type Logger = typeof logger;
