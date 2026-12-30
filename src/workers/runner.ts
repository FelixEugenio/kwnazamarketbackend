import { env } from "../config/env";
import type { Container } from "../container";
import { capturarErro } from "../infrastructure/sentry";
import type { Logger } from "../shared/logger";

export interface CicloWorker {
  /** Pede a paragem, espera o ciclo atual terminar e fecha a fila de emails. */
  parar: () => Promise<void>;
}

/**
 * Ciclo do worker de notificações: outbox → notificações → emails/SMS, mais tarefas periódicas.
 * Usado pelo processo separado (`workers/main.ts`) e, se WORKER_EMBEDDED=true, dentro da própria API
 * (útil em plataformas sem workers gratuitos, como o plano Free do Render).
 * É seguro correr em vários processos ao mesmo tempo (as reivindicações usam FOR UPDATE SKIP LOCKED).
 */
export function iniciarCicloWorker(c: Container, log: Logger): CicloWorker {
  const e = env();
  let parar = false;
  let ultimoAgendamento = 0;
  let acordar: (() => void) | null = null;

  // Com Redis, os emails são enviados por um consumidor BullMQ (concorrência + limite de débito).
  c.filaEmail?.iniciarWorker((id) => c.dispatcher.processarSegura(id));
  log.info({ filaEmail: c.filaEmail?.nome ?? "direto", intervaloMs: e.WORKER_POLL_INTERVAL_MS, emailProvider: c.emailProvider.nome, smsProvider: c.smsProvider.nome }, "worker de notificações iniciado");

  const esperar = (ms: number) => new Promise<void>((r) => {
    const t = setTimeout(r, ms);
    acordar = () => { clearTimeout(t); r(); };
  });

  const ciclo = (async () => {
    while (!parar) {
      try {
        // 1) eventos da outbox → notificações; 2) entregas pendentes → email/SMS.
        const eventos = await c.fila.processarLote();
        const entregas = await c.dispatcher.processarLote();
        // 3) tarefas periódicas (1x por minuto): escalonamento de críticas e resumo diário.
        if (Date.now() - ultimoAgendamento > 60_000) {
          ultimoAgendamento = Date.now();
          await c.agendador.escalarCriticas();
          await c.agendador.resumoDiario();
        }
        // Se houve trabalho, volta logo; senão espera o intervalo (evita ocupar a CPU/BD sem necessidade).
        if (eventos + entregas > 0) continue;
      } catch (erro) {
        log.error({ err: erro }, "erro no ciclo do worker");
        capturarErro(erro);
      }
      if (!parar) await esperar(e.WORKER_POLL_INTERVAL_MS);
    }
  })();

  return {
    parar: async () => {
      parar = true;
      acordar?.();
      await ciclo;
      await c.filaEmail?.fechar();
    },
  };
}
