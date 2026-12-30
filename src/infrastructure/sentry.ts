import * as Sentry from "@sentry/node";
import { env } from "../config/env";

let ativo = false;

// Sentry só liga se houver DSN. Nunca enviamos PII (sendDefaultPii=false) e removemos
// cabeçalhos/corpo sensíveis no beforeSend.
export function iniciarSentry(): void {
  const e = env();
  if (!e.SENTRY_DSN) return;
  Sentry.init({
    dsn: e.SENTRY_DSN,
    environment: e.SENTRY_ENVIRONMENT,
    release: e.SENTRY_RELEASE || undefined,
    tracesSampleRate: e.SENTRY_TRACES_SAMPLE_RATE,
    sendDefaultPii: false,
    beforeSend(evento) {
      if (evento.request) {
        delete evento.request.cookies;
        delete evento.request.data;
        if (evento.request.headers) {
          delete evento.request.headers["authorization"];
          delete evento.request.headers["cookie"];
        }
      }
      if (evento.user) evento.user = { id: evento.user.id };
      return evento;
    },
  });
  ativo = true;
}

export function sentryAtivo(): boolean {
  return ativo;
}

export function capturarErro(erro: unknown, contexto: { correlationId?: string; userId?: string; companyId?: string } = {}): void {
  if (!ativo) return;
  Sentry.withScope((scope) => {
    if (contexto.correlationId) scope.setTag("correlation_id", contexto.correlationId);
    if (contexto.companyId) scope.setTag("company_id", contexto.companyId);
    if (contexto.userId) scope.setUser({ id: contexto.userId }); // apenas o id, sem email/nome
    Sentry.captureException(erro);
  });
}

export async function fecharSentry(): Promise<void> {
  if (ativo) await Sentry.close(2000);
}
