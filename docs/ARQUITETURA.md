# Arquitetura do backend

## Visão geral

```
Browser/PWA/Mobile ──HTTPS──▶ Express (API) ──Prisma──▶ PostgreSQL
                                   │                        ▲
                                   └─ grava eventos (outbox, mesma transação)
                                                            │
                               Worker ── lê outbox ─ cria notificações ─ envia email/SMS (adaptadores)
```
Dois processos com a mesma base de código: `dist/server.js` (HTTP) e `dist/workers/main.js` (assíncrono).

## Camadas e decisões

- **Routes** (`*.routes.ts`): só definem caminho HTTP, middlewares (autenticação e permissões) e o controller que trata cada pedido. **Controllers** (`*.controller.ts`): validam o pedido com Zod, obtêm a identidade autenticada (`ctxDe`), chamam o serviço e devolvem o código HTTP e o JSON. Não têm regras de negócio. **Services**: regras de negócio e transações; não falam com o Prisma diretamente (exceto para abrir transações). **DTOs** (`*.dto.ts`): schemas Zod de entrada, tipos inferidos, interfaces de resposta e mapeadores. **Models** (`*.model.ts`): tipos derivados do Prisma (`GetPayload`, constantes `INCLUIR_*`). **Repositories** (`*.repository.ts`): todo o acesso a dados do módulo; recebem um `Db` (cliente ou transação) e `withTx(tx)` devolve uma cópia ligada à transação, por isso os serviços continuam a controlar a atomicidade. **Exceptions** (`src/exceptions`): `AppException` e subclasses (`NotFoundException`, `ConflictException`, `BusinessRuleException`, `ValidationException`, …) lançadas pelos serviços e convertidas em JSON pelo error handler; `shared/errors.ts` (`erros.*`) mantém-se só como atalho de compatibilidade. Fluxo: routes → controller → service → repository. Os pontos substituíveis (gateway de pagamentos, email, SMS, armazenamento de imagens, fila de emails) têm **interfaces e adaptadores** injetados em `container.ts`; os serviços recebem o repositório por omissão (`repo = new XRepository(db)`), o que permite trocá-lo por um falso em testes.
- **Injeção de dependências manual** (`criarContainer`): os testes trocam fornecedores por duplos de teste (`tests/doubles.ts`) sem *mocks* globais.
- **Unit of Work**: `emTransacao(db, tx => …)`; venda, linhas, pagamentos, stock, caixa, auditoria e outbox gravam-se na mesma transação.
- **Máquinas de estado** (`shared/stateMachine.ts`): documento, compra, entrega de notificação.
- **Erros centralizados**: `AppError` → `{ erro: { codigo, mensagem, detalhes?, correlationId } }`; erros inesperados → 500 genérico (sem stack) + log + Sentry.

## Dinheiro

`NUMERIC(14,2)` (quantidades `NUMERIC(14,3)`), decimal.js com arredondamento *metade para cima*, 2 casas. Preços de venda **incluem imposto** (como no front): `base = líquido / (1 + taxa)`. O desconto é distribuído pelas linhas proporcionalmente; a última linha absorve o arredondamento. A API devolve dinheiro como **string**.

## Segurança

- Access JWT (HS256, 15 min) com `sub, cid, sid, fam`; em cada pedido valida-se utilizador ativo e que a sessão (família do refresh) não foi revogada, logo **logout é imediato**.
- Refresh token opaco (48 bytes), guardado só como SHA-256; **rotação** a cada uso; reutilização de um token já rodado revoga a família inteira.
- Argon2id para palavras-passe e PIN do gerente. Bloqueio temporário por falhas; tempo de resposta igualado para emails inexistentes.
- Rate limiting geral e mais apertado em login/refresh. Helmet. CORS por lista de origens (`*` proibido em produção). Corpo JSON limitado a 1 MB.
- **Multi-tenant**: `companyId`/`storeId` só do JWT; todas as consultas filtram por `companyId`; ids de outras empresas devolvem 404. O worker e a outbox também carregam `companyId`.
- Auditoria (`AuditLog`) na mesma transação; valores com chaves `pass|hash|token|secret|pin` são redigidos. Logs Pino redigem cabeçalhos de autorização, palavras-passe, tokens, email, telefone e NIF.
- **Retenção**: logs Pino vão para stdout (a retenção é da plataforma — recomendado 30–90 dias). `AuditLog` mantém-se (recomendado ≥ 5 anos por razões comerciais/fiscais; confirmar com contabilista). Purga automática **não implementada**.

## Fila persistente — justificação

Usei **PostgreSQL + Transactional Outbox** (tabelas `NotificationOutbox` e `NotificationDelivery`, consumo com bloqueio por linha `FOR UPDATE SKIP LOCKED`) em vez de Redis/BullMQ porque: (1) o volume de um minimercado é baixo; (2) o evento fica **na mesma transação** da venda (nunca se perde nem se emite sem a venda existir); (3) menos infraestrutura para operar. Limite conhecido: acima de milhares de mensagens por minuto convém migrar para um broker; os serviços já estão isolados atrás de `NotificationQueueService`.

## Limitações assumidas

Sem Redis → rate limiting em memória por instância (com várias réplicas, cada uma conta à parte; para réplicas usar um *store* partilhado). Sem tempo-real (WebSocket/SSE): o front deve fazer *polling* de `/notifications/unread-count`.
