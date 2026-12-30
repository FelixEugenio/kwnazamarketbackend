# Guia completo para testar o KwanzaMarket (backend)

Comandos para **Windows PowerShell**, dentro da pasta do projeto (a que tem `package.json`). Dura ~30 min na primeira vez.

> **Aviso importante:** os testes automáticos de integração e e2e **apagam todas as tabelas** da base que usarem. Use SEMPRE uma base separada (`kwanzamarket_test`), nunca a `kwanzamarket`.
> **Estado honesto:** estes testes foram escritos mas nunca tinham sido executados quando este guia foi feito. Falhas na 1.ª execução são normais; podem ser erro do teste ou bug real; diga qual é qual ao corrigir.

---

## 0. Pré-requisitos

| Ferramenta | Para quê | Como verificar |
|---|---|---|
| Docker Desktop (a correr) | API, PostgreSQL, Redis | `docker --version` |
| Node.js 20.11+ (recomendado 22) | testes automáticos e scripts | `node --version` |
| Insomnia | testes manuais das rotas | abrir a aplicação |

A aplicação deve estar a correr:
```powershell
docker compose up --build -d db redis migrate api worker
docker compose ps          # db, redis, api, worker em "running"/"healthy"; migrate em "exited (0)"
docker compose logs --tail 30 api
```
Deve ver `"API KwanzaMarket iniciada"`. Teste rápido: abra `http://localhost:4000/health` (deve responder `ok`) e `http://localhost:4000/ready` (confirma base de dados).

Arranque inicial (só uma vez; defina `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `EMPRESA_NOME`):
```powershell
docker compose --profile seed run --rm seed
```
Só é criado o administrador; crie os restantes utilizadores na aplicação.

---

## 1. Preparar o ambiente de testes automáticos

```powershell
npm install
docker compose exec db psql -U kwanza -d postgres -c "CREATE DATABASE kwanzamarket_test;"
$env:DATABASE_URL="postgresql://kwanza:kwanza@localhost:5432/kwanzamarket_test"
npx prisma db push
$env:TEST_DATABASE_URL="postgresql://kwanza:kwanza@localhost:5432/kwanzamarket_test"
```
- Se o `CREATE DATABASE` disser que já existe, está bem.
- As variáveis `$env:` valem só para a janela atual do PowerShell. **Se abrir outra janela, defina-as de novo.** Sem `TEST_DATABASE_URL`, os testes de integração/e2e são **ignorados em silêncio** (aparecem como "skipped").

---

## 2. Os níveis de teste (do mais rápido ao mais lento)

### 2.1 Verificação de tipos (30 s) — apanha erros de compilação
```powershell
npm run typecheck
```
Sucesso = nenhuma linha `error TS`.

### 2.2 Testes unitários (segundos) — lógica pura, sem BD
```powershell
npm run test:unit
```
| Ficheiro | O que garante |
|---|---|
| `money-calc` | contas em Decimal, arredondamentos, impostos, desconto distribuído |
| `pagamentos-venda` | preços calculados no servidor, troco, pagamentos mistos, Multicaixa |
| `notificacoes` | telefones +244, backoff, transições de estado, preferências |
| `sync-e-estados` | conflitos, cursor, máquinas de estado |
| `seguranca` | Argon2id, JWT, HMAC, redação de dados sensíveis |
| `email-templates` | desenho dos emails, escape de HTML, links seguros |
| `imagens-cache-fila` | tipo de imagem pelos bytes, cache e invalidação, fila |

### 2.3 Testes de integração (1–3 min) — API + PostgreSQL reais
```powershell
npm run test:integration
```
Cobrem: segurança e cabeçalhos HTTP; **vendas** (total, troco, stock, idempotência, pedidos simultâneos, concorrência de stock, anulação, caixa, **isolamento entre empresas**); **autenticação** (login, refresh com rotação, reutilização de token, bloqueio, logout); **sync** offline (duplicados, falha parcial); **outbox → notificações**; permissões de administração.

### 2.4 Testes e2e (1–3 min) — fluxos ponta a ponta
```powershell
npm run test:e2e
```
Cobrem: criar produto com imagem (multipart) e sem; trocar e remover imagem; cache de listagens e invalidação; compensação se a BD falhar a meio; rate limit de uploads e de login (429); evento → fila → email enviado; falha da fila → envio direto.
Usam **duplos de teste** (`tests/doubles.ts`) de Cloudinary, Redis e email (nada externo é contactado).

### 2.5 Tudo de seguida
```powershell
npm test
```

### 2.6 Ler o resultado
- `✓` passou · `×`/`FAIL` falhou · `↓`/`skipped` ignorado (provável falta de `TEST_DATABASE_URL`).
- No fim: `Test Files X passed | Y failed`, `Tests N passed | M failed`.
- Um teste isolado: `npx vitest run tests/integration/vendas.test.ts -t "idempotência"`
- Modo observação: `npm run test:watch`.

---

## 3. Testes manuais no Insomnia (todas as rotas)

1. **Import:** Application → Import → `docs/insomnia-kwanzamarket.json` (82 pedidos, 16 pastas).
2. **Ambiente:** `baseUrl=http://localhost:4000/api/v1`, `rootUrl=http://localhost:4000`, `email=<o seu ADMIN_EMAIL>`, `password=<a do seed>`.
3. **Ordem sugerida** (cada passo depende dos anteriores):
   1. `00 Saúde`: `/health` e `/ready` → 200.
   2. `01 Autenticação`: **Login** (200 com `sessao.accessToken`), Quem sou eu, Refresh. **Não** corra "Alterar palavra-passe" sem querer: termina todas as sessões.
   3. `04 Catálogo`: listar, por código de barras `5601000000011`, criar produto, **criar produto com imagem** (escolha um JPEG/PNG/WebP no campo `imagem`), definir/remover imagem, atualizar (precisa de `versao`).
   4. **Abrir caixa** (pasta Caixa), obrigatório antes de vender.
   5. Vendas: criar venda, obter, listar, recibo, anular (pede motivo).
   6. Stock, compras, despesas, clientes/fornecedores, relatórios, utilizadores, configurações, notificações, auditoria, sync.
4. **O que verificar em cada resposta:** código HTTP esperado; dinheiro sempre como **texto** (`"1100.00"`); IDs devolvidos; mensagens de erro em português.

### Cenários de erro a provar à mão (cada um deve falhar COMO esperado)
| Pedido | Esperado |
|---|---|
| qualquer rota sem token | 401 |
| login com palavra-passe errada 11× | 429, e conta pode bloquear |
| login como `caixa@` e chamar `/users` ou `/settings` (PUT) | 403 |
| criar venda sem caixa aberta | 422 com `SEM_CAIXA_ABERTA` |
| criar venda com `idempotencyKey` repetida | devolve a **mesma** venda, sem duplicar |
| criar venda com mais quantidade que o stock | recusada |
| atualizar produto com `versao` antiga | 409 (conflito) |
| enviar `.pdf` ou `.gif` em `imagem` | 415 |
| imagem maior que `IMAGE_MAX_MB` | 413 |
| 31 uploads num minuto | 429 |

### Isolamento entre empresas (o teste mais importante)
Crie uma 2.ª empresa (ou use o teste de integração `vendas`, que já o faz) e confirme que **nunca** vê produtos, vendas ou utilizadores de outra empresa com um ID de outra.

---

## 4. Testar Redis, fila de emails e cache

```powershell
docker compose exec redis redis-cli ping            # PONG
docker compose exec redis redis-cli --scan --pattern "kz:*"   # chaves de cache/rate limit
docker compose logs -f worker                        # envio de emails em background
```
- **Cache:** liste categorias 2× (a 2.ª não toca na BD); crie uma categoria → a lista seguinte já a mostra (invalidação).
- **Fila de emails:** convide um utilizador (`POST /users`) → no `worker` aparece o envio. Sem fornecedor real, o email fica **desativado** e o envio falha visivelmente (fica só no log), não chega a nenhuma caixa de correio.
- **Resiliência:** `docker compose stop redis`, faça pedidos → a API **continua a responder** (sem cache/limite partilhado); `docker compose start redis` e volta ao normal.
- **Visualizar os emails:** `npm run email:preview` e abra os `.html` da pasta `email-preview` no browser.

## 5. Testar imagens (Cloudinary)
- **Desativado (por omissão):** o envio de imagens é recusado com 503.
- **Real:** no `.env` ponha `IMAGE_STORAGE=cloudinary` e `CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET`; `docker compose up -d api worker`; crie um produto com imagem e abra o `imagemUrl` no browser. Confirme na consola do Cloudinary a pasta `kwanzamarket/`. Remover a imagem do produto também a apaga lá.

---

## 6. Teste de carga (desempenho)
Ver `docs/CARGA.md`. Resumo:
```powershell
$env:DATABASE_URL="postgresql://kwanza:kwanza@localhost:5432/kwanzamarket"
$env:PRODUTOS="50000"; $env:VENDAS="500000"; npm run seed:volume
docker compose stop api
$env:RATE_LIMIT_MAX="1000000"; $env:RATE_LIMIT_LOGIN_MAX="100000"; docker compose up -d api
$env:SENHA="<palavra-passe do seed>"; $env:BASE_URL="http://localhost:4000/api/v1"; npm run carga
```
Depois: `npm run seed:volume -- --limpar` e `docker compose up -d api` (sem os limites altos).
Metas (p95): venda < 300 ms · listagem < 300 ms · código de barras < 150 ms · relatório < 1,5 s · erros < 1 %.

---

## 7. Checklist final

- [ ] `npm run typecheck` sem erros
- [ ] `npm run test:unit` verde
- [ ] `npm run test:integration` verde (não "skipped")
- [ ] `npm run test:e2e` verde (não "skipped")
- [ ] Insomnia: fluxo login → caixa → venda → anular funciona
- [ ] Cenários de erro da secção 3 respondem como esperado
- [ ] Redis parado: API continua a responder
- [ ] Teste de carga dentro das metas (ou consultas lentas identificadas)

## 8. Problemas comuns

| Sintoma | Causa provável / solução |
|---|---|
| testes aparecem "skipped" | `TEST_DATABASE_URL` não definida nesta janela |
| `database "kwanzamarket_test" does not exist` | refaça o passo 1 (CREATE DATABASE) |
| `Can't reach database server` | `docker compose ps`: o `db` tem de estar "healthy"; porta 5432 livre |
| `relation ... does not exist` | falta `npx prisma db push` com `DATABASE_URL` da base de teste |
| `429` nos testes de carga | falta subir a API com `RATE_LIMIT_MAX` alto |
| venda recusada "Abra a caixa" | corra "Abrir caixa" primeiro |
| `address already in use` | outro processo na porta 4000/5432/6379 |
| build do Docker falha | cole as linhas `error TS` completas |

**Ao reportar uma falha**, envie: o comando, o nome do teste, a mensagem de erro completa e `docker compose logs --tail 50 api`.
