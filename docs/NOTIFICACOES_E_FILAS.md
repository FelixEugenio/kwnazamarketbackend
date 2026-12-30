# Notificações, fila persistente e worker

## Fluxo

1. Um facto de negócio (venda anulada, stock baixo, diferença de caixa…) chama `publicarEvento(tx, …)` **dentro da mesma transação** → linha em `NotificationOutbox` (`dedupeKey` opcional evita repetidos).
2. O **worker** (`npm run start:worker`) faz ciclos de: recuperar tarefas presas → reivindicar eventos (`FOR UPDATE SKIP LOCKED`) → criar `Notification` + `NotificationRecipient` + `NotificationDelivery` por canal (conforme catálogo, prioridade e **preferências**) → reivindicar entregas pendentes e enviá-las pelo adaptador do canal.
3. Tarefas periódicas (1×/min): escalonamento de críticas e resumo diário.

O pedido HTTP nunca espera por email/SMS.

## Canais e estados

`INTERNAL` (vai direto a `DELIVERED`), `EMAIL`, `SMS`. Estados: `PENDING → PROCESSING → SENT → DELIVERED`, `FAILED` (→ `PENDING` por reprocessamento), `CANCELLED`. Transições validadas em código (`transicaoValida`). **`SENT` ≠ entregue**: só o webhook do fornecedor leva a `DELIVERED`; sem webhook, mostra-se o último estado conhecido (`SENT`).

## Prioridades e destinatários

LOW/NORMAL/HIGH/CRITICAL. Catálogo (`notification.catalog.ts`): `stock.low`, `stock.out`, `sale.completed` (opt-in), `sale.voided`, `cash.opened`, `cash.closed`, `cash.difference`, `purchase.received`, `payment.failed`, `sync.conflict`, `security.alert`, `permissions.changed`, `daily.summary` (+ `sync.stock_negative`, comunicados). Cada tipo define papéis destinatários, modelo interno/email e, só quando faz sentido, um **modelo SMS curto sem dados sensíveis**.

Regras por omissão: interno sempre; email a partir de HIGH (se o utilizador tem email); SMS só CRITICAL e só se o tipo tiver modelo SMS e o utilizador tiver telefone. O utilizador pode ajustar por tipo/canal/prioridade mínima (`PUT /notification-preferences`), **exceto** o canal interno em notificações CRÍTICAS (não se desliga). **Escalonamento**: crítica sem leitura após `CRITICAL_ESCALATION_MINUTES` → SMS aos administradores (uma vez).

## Retentativas

Backoff exponencial com jitter (base 30 s, máx. 1 h, ±20 %), até `NOTIFICATION_MAX_ATTEMPTS` (5). Erros permanentes (email inválido, modelo inválido, 4xx do fornecedor) vão direto a `FAILED`. Timeout por envio `NOTIFICATION_SEND_TIMEOUT_MS`. Entregas/eventos presos em `PROCESSING` > `NOTIFICATION_LOCK_TIMEOUT_MS` voltam à fila (recuperação após queda do worker). **Entrega exatamente uma vez não é garantida** (se o worker cair depois de o fornecedor aceitar e antes de gravar, a mensagem pode repetir-se; o `reference` enviado ao fornecedor permite-lhe deduplicar se suportar).

Falha definitiva gera alerta aos administradores. SMS: limite diário por empresa (`SMS_DAILY_LIMIT`, controlo de custos). Telefones normalizados para `+244 9XXXXXXXX`; inválidos → falha permanente. Destinos guardados **mascarados**.

## Administração

`GET /admin/notification-deliveries` (filtros: estado, canal, datas), `/metrics` (volumes por canal/estado, atraso da entrega mais antiga, outbox pendente/falhada), `POST …/:id/retry` e `POST /admin/notification-outbox/:id/retry` (apenas `FAILED`/`CANCELLED`, da própria empresa, **auditado** em `NotificationAuditLog`). Permissão `configuracoes.aceder`.

## Webhooks de estado (email/SMS)

`POST /api/v1/webhooks/email|sms`, corpo `{ providerMessageId, estado: "DELIVERED"|"FAILED"|"BOUNCED", motivo? }`, cabeçalho `x-signature` = HMAC-SHA256 hex do **corpo bruto** com `NOTIFICATION_WEBHOOK_SECRET`. São idempotentes (webhook repetido não reaplica; transições inválidas são ignoradas). **Os fornecedores reais têm formatos e assinaturas próprios**: será preciso um adaptador de webhook por fornecedor.

## Offline

Notificações sincronizam via `sync/pull` (`notificacoes`) e as alterações de leitura/arquivo via `sync/push` (`notificacao.marcar_lida|arquivar`), idempotentes. O dispositivo **nunca** envia email/SMS.

## Métricas e alertas

Há `GET /admin/notification-deliveries/metrics` (para um painel ou um *scraper*). Alertas automáticos (atraso da fila, aumento de falhas) **não estão criados**: configure no Sentry/Grafana/UptimeRobot usando essas métricas e os logs do worker.

## Envio de emails em background (BullMQ + Redis)

- O dispatcher reivindica entregas EMAIL (`SKIP LOCKED`) e **entrega-as à fila BullMQ** (`infrastructure/emailQueue.ts`); o worker (`npm run start:worker`) consome a fila com `EMAIL_QUEUE_CONCURRENCY` e limite `EMAIL_QUEUE_RATE_PER_SECOND`. SMS continua a ser enviado diretamente.
- **O PostgreSQL continua a ser a fonte de verdade**: estado, tentativas e backoff são decididos pelo dispatcher; os jobs BullMQ têm `attempts: 1` e `jobId = <entrega>-t<tentativa>`. Se o job se perder (Redis reiniciado), a recuperação de entregas presas volta a pô-la em fila.
- Sem Redis (`REDIS_URL` vazio) ou com `EMAIL_QUEUE_ENABLED=false`, o envio é direto. Se o Redis falhar em runtime, a entrega é enviada diretamente (a notificação não fica parada).
- O processamento é idempotente: só executa se a entrega ainda estiver `PROCESSING`.

## Modelos de email (design)

`src/modules/notifications/email/` — layout HTML em tabelas com estilos inline, compatível com Outlook/Gmail, modo escuro, texto escapado e só links http(s). Há um desenho por evento (`DESENHOS_EMAIL`) e sempre versão texto. Emails transacionais (convite de utilizador, palavra-passe alterada, conta bloqueada) são enviados independentemente das preferências. Pré-visualização: `npx tsx scripts/email-preview.ts` gera um HTML por tipo em `./email-preview`.
