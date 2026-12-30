# Guia de testes

```bash
npm test                 # tudo; os de integração são ignorados sem TEST_DATABASE_URL
npm run test:unit        # lógica pura, sem BD
TEST_DATABASE_URL=… npm run test:e2e   # ponta a ponta HTTP (precisa de PostgreSQL; Redis/Cloudinary/fila são substituídos por versões em memória)
TEST_DATABASE_URL=postgresql://kwanza:kwanza@localhost:5432/kwanzamarket_test npm run test:integration
```
Para os de integração: crie uma base **descartável** (`createdb kwanzamarket_test`), aplique o esquema (`DATABASE_URL=… npx prisma migrate deploy`) e exporte `TEST_DATABASE_URL`. **Os testes apagam todas as tabelas dessa base — nunca aponte para dados reais.**

## O que cobrem

| Ficheiro | Cobre |
|---|---|
| `unit/money-calc` | precisão decimal, arredondamentos, distribuição de desconto, impostos por taxa, compras |
| `unit/pagamentos-venda` | preços do servidor, validação de itens/descontos, troco, pagamentos mistos, Multicaixa Express |
| `unit/notificacoes` | telefones +244, backoff/jitter, limite de tentativas, transições, modelos, preferências |
| `unit/sync-e-estados` | classificação de conflitos, cursor, backoff, máquinas de estado, rótulos de pagamento |
| `unit/seguranca` | Argon2id, JWT, refresh hash, HMAC, redação na auditoria, validação de configuração |
| `unit/email-templates` | layout/desenho dos emails por evento, escape de HTML, links seguros, versão texto |
| `unit/imagens-cache-fila` | deteção de tipo de imagem (magic bytes), armazenamento de teste, cache com invalidação por versão, fila em memória |
| `e2e/produtos-imagens-cache` | criar produto com imagem (multipart) e JSON, trocar/remover imagem, cache de listagens e invalidação, compensação se a BD falhar |
| `e2e/rate-limit-uploads`, `e2e/rate-limit-login` | 429 após o limite de uploads por utilizador e de tentativas de login |
| `e2e/emails-background` | evento → entrega → job na fila → envio; falha da fila → envio direto; idempotência |
| `integration/http-basico` | cabeçalhos, CORS, 404/400/401, OpenAPI (sem BD) |
| `integration/vendas` | total/troco/stock, idempotência (inclui pedidos simultâneos), concorrência de stock, numeração, anulação e permissões, caixa, **isolamento entre empresas** |
| `integration/auth-sync-notificacoes` | login/refresh/rotação/reutilização/logout/bloqueio, sync push (duplicado, falha parcial) e pull, outbox → notificação, permissões de admin |

## Ainda por testar (precisa de ambiente real)

Fornecedores reais de email/SMS e webhooks; Multicaixa real; PWA offline em Android/iPhone (reabertura, perda de rede a meio, câmara/códigos de barras); carga; falhas de BD a meio de uma transação; captura do Sentry com um DSN real (verificar no painel que não chegam dados sensíveis).

## Testar todas as rotas no Insomnia

Importe `docs/insomnia-kwanzamarket.json` (Application → Import). A coleção tem 82 pedidos (inclui criar produto com imagem multipart: escolha o ficheiro no campo "imagem") organizados em 16 pastas e usa as credenciais de demonstração (`admin@girassol-demo.example` / `Demo-Kwanza2026`, alteráveis no ambiente "Base Environment"). O token de acesso e os ids (produto, venda, compra…) são obtidos automaticamente das respostas de outros pedidos; basta enviar os pedidos de cima para baixo. Os pedidos de logout e de alteração de palavra-passe terminam sessões: use-os no fim.

## Nota honesta sobre os testes novos (imagens, cache, fila, e-mails, camadas)

Foram **escritos mas não executados** (o registo npm está bloqueado onde o código foi produzido). Nesse ambiente só se verificou sintaxe TypeScript (143 ficheiros, 0 erros) e consistência de tipos descontando módulos em falta. Execute `npm install && npm run build && npm test` e `npm run test:e2e` e reporte falhas. O Cloudinary real, o Redis real e um fornecedor de email real **nunca foram contactados**.
