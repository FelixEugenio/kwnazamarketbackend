import type { Redis } from "ioredis";
import type { Logger } from "../shared/logger";

// Cache com invalidação por "namespace" e por empresa (multi-tenant).
//
// Como funciona: cada (empresa, namespace) tem um número de versão. A chave do valor inclui essa versão.
// Para invalidar tudo de um namespace basta incrementar a versão (uma única operação) — as chaves
// antigas deixam de ser lidas e expiram sozinhas pelo TTL. Isto evita varrer/apagar chaves no Redis.
//
// Regra de ouro: a cache é uma otimização. Se o Redis falhar, a aplicação continua a funcionar
// (vai à base de dados) — nunca devolve erro ao utilizador por causa da cache.

export interface Cache {
  /** Devolve o valor em cache ou calcula-o, guarda-o e devolve-o. */
  obterOuCalcular<T>(empresaId: string, namespace: string, chave: string, ttlSegundos: number, calcular: () => Promise<T>): Promise<T>;
  /** Invalida todos os valores de um namespace de uma empresa. */
  invalidar(empresaId: string, namespace: string): Promise<void>;
  readonly nome: string;
}

export class RedisCache implements Cache {
  readonly nome = "redis";
  constructor(private readonly redis: Redis, private readonly prefixo: string, private readonly log?: Logger) {}

  private chaveVersao(empresaId: string, ns: string) {
    return `${this.prefixo}:cachever:${empresaId}:${ns}`;
  }

  async obterOuCalcular<T>(empresaId: string, ns: string, chave: string, ttl: number, calcular: () => Promise<T>): Promise<T> {
    let chaveFinal: string | null = null;
    try {
      const versao = (await this.redis.get(this.chaveVersao(empresaId, ns))) ?? "0";
      chaveFinal = `${this.prefixo}:cache:${empresaId}:${ns}:v${versao}:${chave}`;
      const guardado = await this.redis.get(chaveFinal);
      if (guardado !== null) return JSON.parse(guardado) as T;
    } catch (err) {
      this.log?.warn({ err: (err as Error).message, ns }, "cache indisponível (leitura); a usar a base de dados");
      chaveFinal = null;
    }
    const valor = await calcular();
    if (chaveFinal) {
      try {
        await this.redis.set(chaveFinal, JSON.stringify(valor), "EX", ttl);
      } catch (err) {
        this.log?.warn({ err: (err as Error).message, ns }, "cache indisponível (escrita)");
      }
    }
    return valor;
  }

  async invalidar(empresaId: string, ns: string): Promise<void> {
    try {
      await this.redis.incr(this.chaveVersao(empresaId, ns));
    } catch (err) {
      this.log?.warn({ err: (err as Error).message, ns }, "falha ao invalidar cache");
    }
  }
}

/** Cache em memória (um só processo): usada sem Redis e nos testes. Mesma semântica de versões. */
export class MemoryCache implements Cache {
  readonly nome = "memoria";
  private readonly valores = new Map<string, { ate: number; valor: string }>();
  private readonly versoes = new Map<string, number>();
  /** Contadores para os testes verificarem se a cache foi usada. */
  hits = 0;
  misses = 0;

  async obterOuCalcular<T>(empresaId: string, ns: string, chave: string, ttl: number, calcular: () => Promise<T>): Promise<T> {
    const versao = this.versoes.get(`${empresaId}:${ns}`) ?? 0;
    const k = `${empresaId}:${ns}:v${versao}:${chave}`;
    const e = this.valores.get(k);
    if (e && e.ate > Date.now()) {
      this.hits++;
      return JSON.parse(e.valor) as T;
    }
    this.misses++;
    const valor = await calcular();
    this.valores.set(k, { ate: Date.now() + ttl * 1000, valor: JSON.stringify(valor) });
    // Evita crescimento sem limite num processo longo.
    if (this.valores.size > 5000) for (const [kk, v] of this.valores) if (v.ate < Date.now()) this.valores.delete(kk);
    return valor;
  }

  async invalidar(empresaId: string, ns: string): Promise<void> {
    this.versoes.set(`${empresaId}:${ns}`, (this.versoes.get(`${empresaId}:${ns}`) ?? 0) + 1);
  }
}

/** Cache desligada (CACHE_ENABLED=false): calcula sempre. */
export class SemCache implements Cache {
  readonly nome = "desligada";
  async obterOuCalcular<T>(_e: string, _n: string, _c: string, _t: number, calcular: () => Promise<T>): Promise<T> {
    return calcular();
  }
  async invalidar(): Promise<void> {}
}

// Namespaces usados na aplicação (um sítio só, para não haver erros de escrita).
export const NS = { catalogo: "catalogo", loja: "loja", relatorios: "relatorios", permissoes: "permissoes" } as const;
