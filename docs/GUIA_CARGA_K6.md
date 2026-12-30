# Teste de carga com k6: passo a passo (só com Docker)

Comandos para **Windows PowerShell**, dentro da pasta do projeto (a que tem `docker-compose.yml`). Não precisa de Node nem de instalar o k6.

> **Estado honesto:** estes passos e scripts foram escritos mas nunca executados por mim. Se algum comando falhar, copie a mensagem completa e envie-a.
> **Nunca** faça isto numa base de dados de produção.

## Passo 0: pré-requisitos
- Docker Desktop **aberto e a correr** (`docker --version`).
- Portas livres: 4000 (API), 5432 (PostgreSQL), 6379 (Redis).
- ~5 GB livres em disco para 500 000 vendas.

## Passo 1: começar do zero (opcional, recomendado na 1.ª vez)
Apaga contentores e dados antigos para o teste não ficar misturado:
```powershell
docker compose down -v
```
(`-v` apaga a base de dados e o Redis deste projeto.)

## Passo 2: arrancar a aplicação COM limites altos de pedidos
O limite normal (300 pedidos/min por IP) bloquearia o teste: o k6 corre todo do mesmo IP. As variáveis abaixo só valem para este teste.
```powershell
$env:RATE_LIMIT_MAX="1000000"
$env:RATE_LIMIT_LOGIN_MAX="100000"
docker compose up --build -d db redis migrate api worker
```
Verifique:
```powershell
docker compose ps
docker compose logs --tail 20 api
```
- `migrate` deve estar em `exited (0)`; `db`, `redis` e `api` em `healthy`/`running`.
- No log da API deve aparecer `API KwanzaMarket iniciada`.
- No browser: `http://localhost:4000/ready` responde sem erro.

## Passo 3: arranque inicial (empresa e administrador)
Defina a palavra-passe que quiser (vai precisar dela no k6):
```powershell
$env:ADMIN_EMAIL="eu@empresa.ao"; $env:ADMIN_PASSWORD="UmaSenhaForte123"; $env:EMPRESA_NOME="A Minha Loja"
docker compose --profile seed run --rm -e SEED_PASSWORD=$env:SEED_PASSWORD seed
```
Deve confirmar a criação da empresa e do administrador. Se disser que já existe, está bem.
Utilizador do teste: o `ADMIN_EMAIL` que definiu (passe-o ao k6 como `EMAIL`) com a palavra-passe (`SENHA`).

## Passo 4: seed de VOLUME (muitos produtos e vendas)
**Comece pequeno** para confirmar que tudo funciona (1–2 min):
```powershell
$env:PRODUTOS="5000"; $env:VENDAS="50000"
docker compose --profile volume run --rm seed-volume
```
Quando funcionar, o volume sério (pode demorar 10–30 min; não feche a janela):
```powershell
docker compose --profile volume run --rm seed-volume npx tsx scripts/seed-volume.ts --limpar
$env:PRODUTOS="50000"; $env:VENDAS="500000"
docker compose --profile volume run --rm seed-volume
```
(o primeiro comando limpa o volume pequeno; o script recusa-se a correr se já houver dados de carga.)
Mostra o progresso (`12345/50000`) e termina com "Concluído". No fim faz `ANALYZE`, o que deixa as estatísticas realistas.

Confirmar os números:
```powershell
docker compose exec db psql -U kwanza -d kwanzamarket -c "SELECT (SELECT count(*) FROM \"Product\") AS produtos, (SELECT count(*) FROM \"Sale\") AS vendas, (SELECT count(*) FROM \"SaleLine\") AS linhas;"
```

## Passo 5: ativar a medição de consultas lentas (recomendado)
Antes do teste, para depois ver quais consultas foram lentas:
```powershell
docker compose exec db psql -U kwanza -d kwanzamarket -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements;"
```
Se der erro a dizer que tem de estar em `shared_preload_libraries`, adicione ao serviço `db` do `docker-compose.yml` a linha `command: ["postgres", "-c", "shared_preload_libraries=pg_stat_statements"]`, e corra `docker compose up -d db`. Pode saltar este passo; só perde a análise do Passo 8.

## Passo 6: correr o teste de carga
```powershell
$env:EMAIL="eu@empresa.ao"; $env:SENHA="UmaSenhaForte123"
$env:CAIXAS="10"
$env:DURACAO="2m"
docker compose --profile carga run --rm k6
```
- `CAIXAS` = utilizadores virtuais a vender (e igual número a pesquisar); `DURACAO` = quanto tempo (`30s`, `2m`, `10m`).
- Comece com `CAIXAS=5 DURACAO=30s` para validar; depois suba (10, 25, 50…).
- Cenários em paralelo: caixas a vender, pesquisa de produtos + código de barras, e relatórios de 30 dias.
- A fase `setup` abre a caixa se estiver fechada. Se falhar com "login falhou", a `SENHA` está errada.

## Passo 7: ler o resultado
No fim o k6 imprime tudo. Procure:
- **`THRESHOLDS`**: cada linha com `✓` passou; com `✗` falhou. Metas (percentil 95, `p(95)`):

| Métrica | Meta |
|---|---|
| `duracao_venda` | < 300 ms |
| `http_req_duration{pedido:listar}` | < 300 ms |
| `http_req_duration{pedido:barras}` | < 150 ms |
| `http_req_duration{pedido:relatorio}` | < 1,5 s |
| `http_req_failed` | < 1 % |

- **`checks_succeeded`** (100 % ideal): se `venda criada (201)` falha, veja o motivo na secção 9.
- **`http_reqs`**: pedidos por segundo atingidos.
- `p(95)` quer dizer: 95 % dos pedidos foram mais rápidos que esse valor.

## Passo 8: investigar o que ficou lento
Consultas mais lentas:
```powershell
docker compose exec db psql -U kwanza -d kwanzamarket -c "SELECT calls, round(mean_exec_time::numeric,1) AS ms_medio, left(query,110) AS consulta FROM pg_stat_statements ORDER BY mean_exec_time DESC LIMIT 15;"
```
Ver o plano de uma consulta lenta (exemplo: pesquisa por nome):
```powershell
docker compose exec db psql -U kwanza -d kwanzamarket -c "EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM \"Product\" WHERE name ILIKE '%carga 12%' LIMIT 20;"
```
`Seq Scan` numa tabela grande = falta índice. Consumo dos contentores durante o teste: `docker stats`.
Guarde os resultados (cole-os ao pedir ajuda): saída do k6, a tabela de consultas lentas e o `docker stats`.

## Passo 9: problemas comuns
| Sintoma | Causa / solução |
|---|---|
| `429` em muitos pedidos | a API não arrancou com `RATE_LIMIT_MAX` alto: refaça o Passo 2 (`docker compose up -d api` na MESMA janela onde definiu `$env:...`) |
| `login falhou (401)` | `SENHA` diferente da usada no seed (Passo 3) |
| `venda criada (201)` falha, resposta 422 | sem caixa aberta ou stock insuficiente; veja o corpo com `docker compose logs --tail 30 api` |
| `Sem produtos de carga` | falta o Passo 4 |
| `Já existem dados de carga` | corra o comando com `--limpar` (Passo 4) |
| seed de volume muito lento | normal com 500 000 vendas; teste primeiro com 5000/50000 |
| `no space left on device` | `docker system prune` (cuidado: apaga coisas não usadas) ou reduza `VENDAS` |
| k6 não liga à API | `docker compose ps`: a `api` tem de estar `healthy` |

## Passo 10: limpar no fim
Remover só os dados de carga (mantém a empresa e o administrador):
```powershell
docker compose --profile volume run --rm seed-volume npx tsx scripts/seed-volume.ts --limpar
```
Voltar aos limites normais de pedidos (**importante**; fecha a janela do PowerShell ou limpe as variáveis):
```powershell
Remove-Item Env:RATE_LIMIT_MAX, Env:RATE_LIMIT_LOGIN_MAX
docker compose up -d api worker
```
Parar tudo: `docker compose down` (mantém os dados) ou `docker compose down -v` (apaga tudo).

## Anexo A: primeiro resultado real e o que mudou

Primeira execução (5 caixas + 5 pesquisas + 2 relatórios, 30 s, Docker Desktop no Windows): venda p95 2,5 s; listagem p95 1,8 s; código de barras p95 0,83 s; relatório p95 2,7 s; ~1 % de vendas falhadas. Tudo acima das metas, mesmo com pouca carga.

Causas prováveis (a confirmar com os passos abaixo):
1. **Pesquisa por nome/código/barras** (`ILIKE '%…%'`) sem índice trigram: varrimento completo em cada pesquisa, e repetido na contagem total. → índices GIN em `prisma/sql/indices-desempenho.sql`, aplicados pelo serviço `migrate`.
2. **Cada pedido autenticado faz 2 consultas à BD** (utilizador + sessão) antes de qualquer trabalho. Por isso até o código de barras (4–5 consultas em série) soma muito.
3. **Máquina partilhada:** a API, o PostgreSQL, o Redis e o k6 correm todos no mesmo Docker Desktop/WSL2; os números absolutos são piores do que num servidor dedicado.

Para repetir a medição depois das alterações (recria o `db` para ativar o `pg_stat_statements` e volta a correr o `migrate` para criar os índices):
```powershell
docker compose up -d db
docker compose run --rm migrate
docker compose exec db psql -U kwanza -d kwanzamarket -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements; SELECT pg_stat_statements_reset();"
docker compose --profile carga run --rm k6
```
Confirmar que os índices existem:
```powershell
docker compose exec db psql -U kwanza -d kwanzamarket -c "\di *trgm*"
```
Medir o custo "à base" do servidor (sem BD pelo meio) e ver se o PC está saturado, durante o teste noutra janela: `docker stats`.
