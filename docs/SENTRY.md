# Sentry e observabilidade

## Backend (implementado)

- `src/server.ts` e `src/workers/main.ts` chamam `iniciarSentry()` **antes** de carregar o resto. Sem `SENTRY_DSN` fica desligado (nada é enviado).
- `sendDefaultPii=false`; `beforeSend` remove cookies, corpo do pedido e cabeçalhos `authorization`/`cookie`; o utilizador reduz-se ao `id`.
- Erros 500 do Express são capturados no `errorHandler` com etiquetas `correlation_id` e `company_id`; erros esperados (`AppError`: 4xx) **não** vão para o Sentry. Falhas inesperadas de sincronização e erros do ciclo do worker também são capturados.
- Tracing: `SENTRY_TRACES_SAMPLE_RATE` (0 a 1; sugestão: 1.0 em dev, 0.05–0.2 em produção). Versão: `SENTRY_RELEASE` (ex.: hash do commit). Ambientes distintos via `SENTRY_ENVIRONMENT`.
- O cliente **nunca** vê *stack traces*: a resposta é `{ erro: { codigo: "ERRO_INTERNO", correlationId } }`. O `correlationId` aparece nos logs Pino, na resposta e no Sentry, para cruzar as três fontes.
- Perfis (`SENTRY_PROFILES_SAMPLE_RATE`): **não configurados**.

## Alertas (a criar no painel do Sentry/monitorização)

Sugeridos: aumento de erros em `/sales` e `/sync/push`; qualquer erro novo no worker; falhas de email/SMS repetidas (ver `GET /admin/notification-deliveries/metrics`); atraso da outbox > 5 min. O Sentry **não substitui** auditoria (`AuditLog`), logs operacionais (Pino) nem monitorização da base de dados.

## Frontend/PWA (NÃO implementado)

Quando a PWA existir: `@sentry/nextjs` com `sendDefaultPii:false`, `beforeSend` a remover conteúdo de vendas, clientes, telefones, emails e tokens; `release` = versão do build; *source maps* privados enviados com token de CI (nunca no bundle); capturar falhas de IndexedDB, sincronização e leitura de códigos de barras. O DSN público pode estar no bundle.
