# Estado real do projeto (implementado × testado × por configurar)

Este documento é deliberadamente literal. Foi escrito no fim da implementação.

## 1. Implementado (código escrito e revisto)

Backend Express/TypeScript strict com: autenticação (JWT curto + refresh token opaco com rotação, deteção de reutilização e revogação; Argon2id; bloqueio por falhas), utilizadores e permissões por papel, empresa/loja (multi-tenant), categorias, taxas, produtos + códigos de barras (versão otimista), clientes, fornecedores, stock por movimentos (loja/reserva, transferências, inventário), vendas transacionais e idempotentes (totais, impostos e troco calculados no servidor com decimal.js; PIN do gerente validado no servidor), faturas/fatura-recibo/recibo/nota de crédito, numeração sequencial atómica por loja/tipo/ano (prefixo DEMO), caixa (uma sessão aberta por loja garantida pela BD), compras com receção única, despesas, relatórios, auditoria (sem segredos), sincronização offline (push/pull/status/conflitos), notificações (internas, email, SMS; outbox transacional; worker; preferências; modelos; escalonamento; resumo diário; administração e reprocessamento; webhooks HMAC), pagamentos Multicaixa em modo simulado, OpenAPI/Swagger, Pino com redação, Sentry (backend), Docker/Compose, seed, testes.

## 2. Realmente executado neste ambiente

O registo npm está bloqueado neste ambiente (proxy 403), por isso **não foi possível instalar dependências, compilar com o `tsc` do projeto, executar Prisma, PostgreSQL nem o Vitest**. O que foi realmente feito:

- Verificação de **sintaxe TypeScript** de todos os 88 ficheiros .ts (`transpileModule`): 0 erros.
- Verificação automática de que **todos os imports relativos e símbolos importados existem**: 0 problemas.
- Verificação de tipos com `tsc` (TypeScript 6.0) sem as dependências instaladas: descartado o ruído de módulos em falta, o único erro real encontrado (tipo de retorno do timeout do dispatcher) foi corrigido.
- Execução real, com um **substituto mínimo do Vitest** (não é o Vitest), dos testes de lógica pura que só precisam de `zod`: **sincronização/estados/cursor/backoff/rótulos (12 passaram)** e **notificações — telefones +244, backoff com jitter, transições de estado, modelos e resolução de preferências (25 passaram)**.

## 3. Escrito mas NÃO executado (precisa de `npm install`, e alguns de PostgreSQL)

- `tests/unit/money-calc`, `pagamentos-venda`, `seguranca` (precisam de decimal.js, argon2, jsonwebtoken). Os valores esperados foram conferidos à mão, mas **não foram executados**.
- `tests/integration/*` (Supertest + PostgreSQL real): vendas, idempotência, concorrência de stock, anulações, isolamento entre empresas, caixa, auth (rotação/reutilização de refresh, bloqueio), sync, outbox/notificações. **Podem precisar de pequenos ajustes** ao correr pela primeira vez. `http-basico.test.ts` não precisa de BD.
- A migração inicial do Prisma **não foi gerada** (ver `docs/MIGRACOES.md`).
- Docker/Compose: **não construído** neste ambiente.

## 4. Precisa de configuração/validação externa

| Item | Estado |
|---|---|
| Multicaixa Express (QR/Referência) | **desativado** (não há integração real); `MULTICAIXA_MODE=real` é recusado em produção. Exige contrato com a EMIS/banco, credenciais e documentação do fornecedor |
| Email | adaptador HTTP genérico escrito (`EMAIL_PROVIDER=http`); **nunca testado contra um fornecedor real**; falta domínio verificado (SPF/DKIM) |
| SMS | idem (`SMS_PROVIDER=http`); **cobertura, preços e requisitos de registo de sender em Angola por verificar** antes de escolher fornecedor |
| Cloudinary | adaptador escrito; `IMAGE_STORAGE=desativado` por omissão (o envio de imagens é recusado com 503). Para real: `IMAGE_STORAGE=cloudinary` + `CLOUDINARY_*`. **Nunca testado contra a conta real** |
| Redis | usado para fila de emails (BullMQ), cache e rate limit; falha aberta (a API funciona sem ele). **Nunca testado contra um Redis real** |
| Sentry | código pronto; precisa de `SENTRY_DSN`; alertas têm de ser criados no painel do Sentry |
| Certificação AGT | **não existe**; os documentos não têm validade fiscal |

- Camadas DTO/Model/Repository/Exceptions em todos os módulos e novos testes unitários/e2e: **só verificados por sintaxe**; a compilação real acontece no `docker build`/`npm run build`.
- Alterações de comportamento a conhecer: o sync usa só `codigosBarras` (o campo `barras` deixou de ser lido); `POST /products` aceita JSON ou multipart; `POST /cash/open` aceita `fundoInicial` ou `fundo`; `/audit-logs` passou a exigir autenticação explicitamente.

## 5. Não feito (fora do pedido explícito de backend ou por falta de ambiente)

- **Adaptação do front-end a PWA** (IndexedDB/Dexie, Service Worker, manifesto, leitura de códigos de barras pela câmara, SyncEngine, Sentry no browser, UI de notificações). O **contrato de API para tudo isto está pronto e documentado** (`PROTOCOLO_OFFLINE.md`, `INTEGRACAO_FRONTEND.md`), mas o front-end continua a usar localStorage.
- Validação em dispositivos Android/iPhone reais.
- Retenção automática de logs/auditoria (política recomendada em `ARQUITETURA.md`; a purga não está automatizada).
- Webhook real do Multicaixa (só a verificação HMAC existe).
