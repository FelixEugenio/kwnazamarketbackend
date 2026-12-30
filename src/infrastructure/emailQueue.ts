import { Queue, Worker } from "bullmq";
import type { Redis } from "ioredis";
import { env } from "../config/env";
import type { Logger } from "../shared/logger";
import { criarRedis } from "./redis";

// Fila de envio de emails em background (BullMQ sobre Redis).
//
// Divisão de responsabilidades (importante para não haver duas "verdades"):
//  - PostgreSQL (NotificationDelivery) continua a ser a fonte de verdade: estado, nº de tentativas, backoff e auditoria.
//  - O BullMQ trata de CONCORRÊNCIA e LIMITE DE DÉBITO (rate limiter) no envio, e tira o envio do ciclo de polling.
//  - Os jobs têm `attempts: 1`: as repetições com backoff são decididas pelo dispatcher (volta a PENDING e é reenfileirado).
// Se o Redis estiver em baixo, o dispatcher envia diretamente (ver NotificationDispatcher.processarLote).

export interface JobEmail {
  entregaId: string;
  /** Nº da tentativa (da base de dados): faz parte do jobId para uma repetição nunca ser ignorada por duplicado. */
  tentativa: number;
}

export interface EmailQueue {
  readonly nome: string;
  enfileirar(jobs: JobEmail[]): Promise<void>;
  /** Quantos jobs estão à espera/em execução (para não reivindicar mais entregas do que a fila aguenta). */
  pendentes(): Promise<number>;
  /** Arranca o consumidor (só no processo worker). */
  iniciarWorker(processar: (entregaId: string) => Promise<void>): void;
  fechar(): Promise<void>;
}

const NOME_FILA = "emails";

/** As ligações só são abertas quando necessário (a API nunca abre ligações BullMQ). */
export class BullEmailQueue implements EmailQueue {
  readonly nome = "bullmq";
  private fila?: Queue<JobEmail>;
  private worker?: Worker<JobEmail>;
  private readonly ligacoes: Redis[] = [];

  constructor(private readonly log: Logger) {}

  private conexao(): Redis {
    const c = criarRedis(this.log, { bullmq: true });
    this.ligacoes.push(c);
    return c;
  }

  private prefixo(): string {
    return `${env().REDIS_PREFIX}:bull`;
  }

  private obterFila(): Queue<JobEmail> {
    if (!this.fila) {
      this.fila = new Queue<JobEmail>(NOME_FILA, {
        connection: this.conexao(),
        prefix: this.prefixo(),
        defaultJobOptions: { attempts: 1, removeOnComplete: true, removeOnFail: { age: 86_400, count: 1000 } },
      });
      this.fila.on("error", (err) => this.log.warn({ err: err.message }, "erro na fila de emails"));
    }
    return this.fila;
  }

  async enfileirar(jobs: JobEmail[]): Promise<void> {
    if (jobs.length === 0) return;
    // O BullMQ não aceita ":" em ids personalizados; o id evita duplicar o mesmo pedido (entrega + tentativa).
    await this.obterFila().addBulk(jobs.map((j) => ({ name: "enviar-email", data: j, opts: { jobId: `${j.entregaId}-t${j.tentativa}` } })));
  }

  async pendentes(): Promise<number> {
    const c = await this.obterFila().getJobCounts("waiting", "active", "delayed");
    return (c.waiting ?? 0) + (c.active ?? 0) + (c.delayed ?? 0);
  }

  iniciarWorker(processar: (entregaId: string) => Promise<void>): void {
    if (this.worker) return;
    const e = env();
    this.worker = new Worker<JobEmail>(NOME_FILA, async (job) => processar(job.data.entregaId), {
      connection: this.conexao(),
      prefix: this.prefixo(),
      concurrency: e.EMAIL_QUEUE_CONCURRENCY,
      // Limite de débito: protege a quota/reputação do fornecedor de email.
      limiter: { max: e.EMAIL_QUEUE_RATE_PER_SECOND, duration: 1000 },
    });
    this.worker.on("failed", (job, err) => this.log.error({ jobId: job?.id, err: err.message }, "job de email falhou"));
    this.worker.on("error", (err) => this.log.warn({ err: err.message }, "erro no worker de emails"));
    this.log.info({ concorrencia: e.EMAIL_QUEUE_CONCURRENCY, porSegundo: e.EMAIL_QUEUE_RATE_PER_SECOND }, "worker de emails (BullMQ) iniciado");
  }

  async fechar(): Promise<void> {
    await this.worker?.close().catch(() => undefined);
    await this.fila?.close().catch(() => undefined);
    for (const c of this.ligacoes) await c.quit().catch(() => undefined);
    this.worker = undefined;
    this.fila = undefined;
    this.ligacoes.length = 0;
  }
}

/** Fila em memória para os testes: regista o que foi enfileirado e permite "consumir" manualmente. */
export class FilaEmailMemoria implements EmailQueue {
  readonly nome = "memoria";
  readonly jobs: JobEmail[] = [];
  falharAoEnfileirar = false;
  private processar?: (entregaId: string) => Promise<void>;

  async enfileirar(jobs: JobEmail[]): Promise<void> {
    if (this.falharAoEnfileirar) throw new Error("redis indisponível (gancho de teste)");
    this.jobs.push(...jobs);
  }
  async pendentes(): Promise<number> {
    return this.jobs.length;
  }
  iniciarWorker(processar: (entregaId: string) => Promise<void>): void {
    this.processar = processar;
  }
  /** Executa todos os jobs pendentes, por ordem. */
  async consumirTudo(): Promise<number> {
    const n = this.jobs.length;
    while (this.jobs.length > 0) {
      const j = this.jobs.shift()!;
      await this.processar?.(j.entregaId);
    }
    return n;
  }
  async fechar(): Promise<void> {}
}
