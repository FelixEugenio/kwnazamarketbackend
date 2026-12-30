# Testes de carga e desempenho

**Estado honesto:** estes scripts foram escritos mas **nunca executados** (o ambiente onde foram escritos não tem PostgreSQL com a aplicação nem acesso ao npm). Os números-alvo abaixo são metas razoáveis, não resultados medidos.

## 1. Gerar volume de dados

```bash
npm run seed                                   # arranque inicial (defina ADMIN_EMAIL, ADMIN_PASSWORD, EMPRESA_NOME)
PRODUTOS=50000 VENDAS=500000 DIAS=365 npm run seed:volume
```
Cria produtos `CARGA-…`, códigos de barras, stock e vendas (com linhas e pagamentos) distribuídas pelos últimos `DIAS` dias, e corre `ANALYZE`. Remover: `npm run seed:volume -- --limpar`. **Nunca em produção.**
Nota: não cria movimentos de stock nem sessões de caixa; serve para medir leituras e relatórios com tabelas grandes.

## 2. Arrancar a API com limites altos (só para o teste)

```bash
RATE_LIMIT_MAX=1000000 RATE_LIMIT_LOGIN_MAX=100000 npm run build && npm start
```
Sem isto, o rate limit (por omissão 300 pedidos/min) bloqueia o teste e o resultado não diz nada sobre a base de dados.

## 3. Correr o teste (k6, via Docker)

```bash
SENHA='<palavra-passe do seed>' CAIXAS=10 DURACAO=2m npm run carga
```
Cenários em paralelo: caixas a vender (2 itens, pago em dinheiro), pesquisa de produtos e leitura por código de barras, e um gerente a pedir relatórios dos últimos 30 dias.

| Métrica (p95) | Meta |
|---|---|
| criar venda | < 300 ms |
| listar/pesquisar produtos | < 300 ms |
| produto por código de barras | < 150 ms |
| relatórios (30 dias) | < 1,5 s |
| pedidos com erro | < 1 % |

## 4. Onde provavelmente vai falhar primeiro (hipóteses a confirmar)

- **Pesquisa de produtos por nome** (`contains`, sem índice trigram) → `Seq Scan`. Correção: `CREATE EXTENSION pg_trgm;` e `CREATE INDEX CONCURRENTLY … USING gin (name gin_trgm_ops)`.
- **Relatórios** sobre centenas de milhares de vendas → confirmar com `EXPLAIN (ANALYZE, BUFFERS)`; índices por `(companyId, storeId, issuedAt)` já existem em `Sale`; `SaleLine` pode precisar de índice composto para o top de produtos. Usar cache (`REPORT_CACHE_TTL_SECONDS`) e, mais tarde, tabelas de resumo diário.
- **Contagem total** (`count`) em cada listagem paginada.
- Venda: concorrência no mesmo produto (locks de stock) e na numeração.

## 5. Como investigar

```sql
-- postgresql.conf: shared_preload_libraries = 'pg_stat_statements'
CREATE EXTENSION pg_stat_statements;
SELECT calls, round(mean_exec_time::numeric,1) AS ms_medio, left(query,120) FROM pg_stat_statements ORDER BY mean_exec_time DESC LIMIT 20;
```
Para cada consulta lenta: `EXPLAIN (ANALYZE, BUFFERS) …`, adicionar o índice no `schema.prisma` (ou SQL manual com `CONCURRENTLY`), gerar migração e repetir o teste. Registe antes/depois.


## Alternativa só com Docker (recomendada no Windows)

Não precisa de Node nem de instalar o k6. Ver o guia passo a passo em `docs/GUIA_CARGA_K6.md`.
