import { Prisma, PrismaClient } from "@prisma/client";
import { env } from "../config/env";

export type Tx = Prisma.TransactionClient;
export type Db = PrismaClient | Tx;

let client: PrismaClient | null = null;

/** Acrescenta o tamanho do pool e o tempo de espera ao URL, a não ser que já estejam definidos nele. */
export function urlComPool(url: string): string {
  const e = env();
  const extra: string[] = [];
  if (!/[?&]connection_limit=/.test(url)) extra.push(`connection_limit=${e.DB_POOL_SIZE}`);
  if (!/[?&]pool_timeout=/.test(url)) extra.push(`pool_timeout=${e.DB_POOL_TIMEOUT_S}`);
  if (extra.length === 0) return url;
  return url + (url.includes("?") ? "&" : "?") + extra.join("&");
}

export function prisma(): PrismaClient {
  if (!client) client = new PrismaClient({ datasourceUrl: urlComPool(env().DATABASE_URL), log: [{ emit: "event", level: "error" }] });
  return client;
}

export async function desligarPrisma(): Promise<void> {
  if (client) await client.$disconnect();
  client = null;
}

/** Unit of Work: toda a operação de escrita de negócio corre numa transação única. */
export function emTransacao<T>(db: PrismaClient, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(fn, { maxWait: 5000, timeout: 20000 });
}

export function eViolacaoUnica(e: unknown, campo?: string): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") return false;
  if (!campo) return true;
  const alvo = (e.meta as { target?: string[] | string } | undefined)?.target;
  return Array.isArray(alvo) ? alvo.includes(campo) : String(alvo ?? "").includes(campo);
}
