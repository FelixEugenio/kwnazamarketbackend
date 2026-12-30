# Protocolo Offline-First

## Princípios

1. O dispositivo grava **primeiro localmente** (IndexedDB) e só mostra "guardada localmente" depois de a gravação terminar com sucesso.
2. O servidor é a autoridade de **hora, ordem e totais**. A hora do dispositivo (`criadoNoDispositivoEm`) é informativa.
3. Cada operação tem um `opId` único (UUID gerado no dispositivo) e, nas vendas, uma `idempotencyKey`. Reenviar **nunca** duplica.
4. **Stock nunca sincroniza como valor absoluto**: chega como movimentos (cada venda gera o seu). Um dispositivo não consegue apagar movimentos de outro.

## Estados locais (apresentar sempre distintos)

`GUARDADA_LOCALMENTE` → `PENDENTE_SINCRONIZACAO` → `SINCRONIZADA` | `REJEITADA` | `CONFLITO`.
Nunca mostrar "confirmada pelo servidor" antes de `SINCRONIZADA` (resposta `APLICADA` ou `DUPLICADA`).

## Endpoints

### `POST /api/v1/sync/push`
```json
{ "deviceId": "telemovel-0001",
  "operacoes": [{
    "opId": "…uuid…", "entidade": "venda", "operacao": "criar",
    "entidadeId": "id-local-opcional", "versao": 3,
    "criadoNoDispositivoEm": "2026-10-25T10:00:00Z",
    "idempotencyKey": "…", "payload": { /* corpo de POST /sales; "totalVisto" é OBRIGATÓRIO nas vendas offline */ } }] }
```
Entidades: `venda, recibo, despesa, cliente, produto, notificacao, preferencia`. Operações: `criar, atualizar, marcar_lida, arquivar, definir`. Máximo 100 por pedido, processadas **em série, pela ordem enviada**.

Resposta (um resultado por operação; falhar uma não impede as restantes):
```json
{ "resultados": [{ "opId": "…", "estado": "APLICADA|DUPLICADA|REJEITADA|CONFLITO|ERRO_TEMPORARIO",
    "entidade": "venda", "entidadeId": "…", "resultado": {…}, "avisos": [], "erro": {…}, "repetivel": false }],
  "horaServidor": "…" }
```
- `APLICADA`/`DUPLICADA` → marcar `SINCRONIZADA` e atualizar o registo local com o `resultado` (número oficial do documento, totais do servidor).
- `REJEITADA` → erro definitivo (validação/permissão): mostrar ao utilizador, **não reenviar**.
- `CONFLITO` → ficar em `CONFLITO` até decisão (ver abaixo).
- `ERRO_TEMPORARIO` (`repetivel: true`) → manter na fila e repetir com **backoff exponencial com jitter** (sugestão: 2 s, 4 s, 8 s … máx. 5 min, ±20 %).

### `GET /api/v1/sync/pull?cursor=…&limite=500&entidades=produtos,clientes,categorias,taxas,notificacoes`
Devolve alterações desde o cursor + `cursor` novo + `temMais`. O cursor é opaco e **recua 30 s** (sobreposição) para não perder transações lentas: o dispositivo deve fazer *upsert por id* (idempotente). Primeira sincronização = sem cursor. Categorias e taxas vêm sempre completas.

### `GET /api/v1/sync/status?deviceId=…`
Resumo de operações por estado do dispositivo, conflitos abertos e hora do servidor.

### `GET /sync/conflicts`, `POST /sync/conflicts/:id/resolve` (permissão `vendas.cancelar`)
Ações: `DESCARTAR` (a operação passa a `REJEITADA`, fica registada) ou `APLICAR` — venda: o gerente indica os pagamentos realmente recebidos e a venda é criada **com os preços do servidor** em nome do utilizador original; produto: a alteração é reaplicada sobre a versão atual. Ambas auditadas.

## Regras de conflito por entidade

| Entidade | Regra |
|---|---|
| Produtos/categorias | `versao` obrigatória em `atualizar`; se o servidor já tem versão superior → **CONFLITO** (nada é sobrescrito) |
| Preços | Alteração exige `precos.alterar`; nunca substitui em silêncio. Na venda, o preço é **sempre o do servidor**; se `totalVisto` ≠ total do servidor → conflito `PRECO_DIVERGENTE` e a venda não é gravada até o gerente decidir |
| Stock | só movimentos. Venda offline já ocorrida fisicamente → o servidor aceita e **o saldo pode ficar negativo**, devolvendo aviso (e evento `stock.low/out`). Reposição/inventário corrigem depois |
| Vendas | a venda original é preservada; `idempotencyKey` impede duplicados; caixa fechada/inexistente → `CONFLITO` (`SEM_CAIXA_ABERTA`) |
| Notificações | ids estáveis; `marcar_lida`/`arquivar` são idempotentes; a repetição nunca cria notificações |
| Preferências | `definir` = última escrita do servidor ganha (por utilizador/tipo/canal) |
| Utilizadores/permissões | **não sincronizam por offline** (operação não suportada → `REJEITADA`): alterações de segurança só online e validadas no servidor |

## Política de venda offline (documentada)

- O stock local é **potencialmente desatualizado** (a UI deve avisar com a hora do último `pull`).
- Permitido offline: vender dinheiro, `TRANSFERENCIA` e `MULTICAIXA` (terminal físico). **Não permitido offline**: Multicaixa Express QR/Referência (precisa de confirmação do fornecedor).
- Descontos offline só com o PIN do gerente: o dispositivo envia o PIN e o servidor valida na sincronização; se inválido → `REJEITADA`.
- Sessão offline: o refresh token dura 30 dias, mas recomenda-se limitar vendas offline a **72 h** sem voltar a autenticar; o servidor rejeita operações de utilizadores entretanto desativados.
- Fecho de caixa offline não é suportado (precisa de totais do servidor).

## Plano PWA (ainda não implementado no front-end)

- **Armazenamento**: Dexie sobre IndexedDB — tabelas `produtos`, `clientes`, `vendas` (com estado local), `fila` (operações), `notificacoes`, `meta` (cursor, deviceId).
- **SyncEngine**: arranque da app, evento `online`, `visibilitychange`, temporizador (60 s) enquanto ativa; processa a fila por ordem; backoff com jitter; atualiza o IndexedDB com os resultados. **iOS não garante execução em segundo plano** — a sincronização retoma ao abrir/reativar a PWA; não prometer "background sync".
- **Service Worker**: *precache* do *shell* da app; atualização com `skipWaiting` **só quando a fila está vazia** (evitar perda de dados), dados nunca em cache do SW.
- **Códigos de barras**: `BarcodeDetector` quando existir; *fallback* com biblioteca JS (ex.: ZXing) — exige HTTPS e permissão de câmara; pesquisa manual sempre disponível. Testar os formatos reais dos produtos (EAN-13, EAN-8, Code128…) em Android e iPhone **antes** de dar como compatível.
