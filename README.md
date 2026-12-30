# KwanzaMarket POS — Backend

API REST do KwanzaMarket POS (mini-mercados em Angola). **Express + TypeScript (strict) + PostgreSQL + Prisma.**

> ⚠️ Nenhum documento emitido tem certificação fiscal AGT.
> ⚠️ **Multicaixa Express**: não há integração real implementada; o módulo fica **desativado** (recusa visivelmente, não finge sucesso).
> Leia `docs/ESTADO_E_LIMITACOES.md` para saber, sem rodeios, o que foi escrito, o que foi testado e o que falta.

## Início rápido (Docker)

```bash
docker compose up --build        # PostgreSQL + migrações + API (4000) + worker de notificações
```
Na 1.ª vez cria automaticamente a empresa, a loja, as taxas base e o administrador:
**`admin@kwanzamarket.ao` / `Kwanza@2026`** (mude a palavra-passe no 1.º acesso). Para usar as suas credenciais, defina
`ADMIN_EMAIL`, `ADMIN_PASSWORD` e `EMPRESA_NOME` num ficheiro `.env` ao lado do `docker-compose.yml`. Em produção
(`NODE_ENV=production`) não há credenciais por omissão: essas três variáveis são obrigatórias.
- API: http://localhost:4000 · Documentação interativa: http://localhost:4000/docs · OpenAPI: `/openapi.json`
- Email, SMS, imagens e Multicaixa ficam **desativados** até configurar fornecedores reais (ver `.env.example`).

## Início rápido (sem Docker)

```bash
cp .env.example .env                 # edite DATABASE_URL e JWT_ACCESS_SECRET
npm install
npm run migrate:init                 # 1ª vez: gera e aplica a migração inicial (ver docs/MIGRACOES.md)
npm run seed                         # cria empresa e administrador (admin@kwanzamarket.ao / Kwanza@2026; ou ADMIN_*/EMPRESA_NOME)
npm run dev                          # API em http://localhost:4000
npm run dev:worker                   # noutro terminal: processa a outbox e envia notificações
```
Requisitos: Node ≥ 20.11 (LTS), PostgreSQL ≥ 13.

## Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` / `dev:worker` | API / worker em modo desenvolvimento (recarrega ao gravar) |
| `npm run build` / `start` / `start:worker` | compila para `dist/` e executa |
| `npm run typecheck` | verificação de tipos (`tsc --noEmit`) |
| `npm test` · `test:unit` · `test:integration` | Vitest (ver `docs/TESTES.md`) |
| `npm run migrate:init` · `prisma:migrate:dev` · `prisma:migrate:deploy` | migrações Prisma |
| `npm run seed` | arranque inicial real (empresa, loja, taxas, administrador) |

## Estrutura

```
src/app.ts, server.ts, container.ts   composição do Express e injeção de dependências
src/config/                           variáveis de ambiente validadas (Zod)
src/middlewares/                      auth/permissões, correlation id, erros, rate limit
src/modules/<módulo>/                 routes (caminhos + permissões) + controller (validação + resposta HTTP) + service (regras de negócio) (+ schemas Zod, mappers)
src/shared/                           dinheiro (decimal.js), cálculos, segurança, erros, máquinas de estado
src/infrastructure/                   Prisma/transações, Sentry, outbox
src/workers/main.ts                   processo do worker (outbox → notificações → email/SMS)
prisma/schema.prisma, seed.ts         modelo de dados e arranque inicial
tests/unit, tests/integration         Vitest + Supertest
docs/                                 documentação (ver abaixo)
```

## Documentação

| Ficheiro | Conteúdo |
|---|---|
| `docs/ESTADO_E_LIMITACOES.md` | **o que está implementado / testado / por configurar** |
| `docs/DIAGNOSTICO_E_MATRIZ.md` | análise do front-end e matriz funcionalidade → endpoint → serviço → modelo |
| `docs/ARQUITETURA.md` | decisões de arquitetura, segurança, multi-tenant, dinheiro |
| `docs/PROTOCOLO_OFFLINE.md` | protocolo de sincronização, conflitos, política de venda offline, plano PWA |
| `docs/NOTIFICACOES_E_FILAS.md` | notificações, outbox, worker, fornecedores de email/SMS, webhooks |
| `docs/PROVEDORES.md` | email/SMS: adaptadores e o que verificar antes de escolher fornecedor |
| `docs/SENTRY.md` | observabilidade, redação de dados, alertas |
| `docs/INTEGRACAO_FRONTEND.md` | como ligar o front-end Next.js a esta API |
| `docs/MIGRACOES.md` · `docs/TESTES.md` · `docs/BACKUP.md` · `docs/RESOLUCAO_PROBLEMAS.md` | operação |


## Novidades: imagens, cache, rate limit, emails em background, camadas

- Imagens de produto no **Cloudinary** (`IMAGE_STORAGE=cloudinary` + `CLOUDINARY_*`; por omissão desativado). Ver `docs/INTEGRACAO_FRONTEND.md`.
- **Redis** (serviço no `docker-compose.yml`): cache com invalidação por versão, rate limit partilhado e fila **BullMQ** para emails (`docs/NOTIFICACOES_E_FILAS.md`).
- **Modelos de email** desenhados para todos os eventos; pré-visualização com `npx tsx scripts/email-preview.ts`.
- Arquitetura em camadas **routes → controller → service → repository**, com DTOs, models e exceptions (`docs/ARQUITETURA.md`).
- Testes e2e: `npm run test:e2e` (`docs/TESTES.md`). Estado real (o que foi ou não executado): `docs/ESTADO_E_LIMITACOES.md`.

- Desempenho: `docs/CARGA.md` (dados de volume `npm run seed:volume` e teste k6 `npm run carga`; nunca executados).

- Guia detalhado de testes: `docs/GUIA_TESTES_COMPLETO.md`.
- Guia do teste de carga só com Docker: `docs/GUIA_CARGA_K6.md`.
- CI (GitHub Actions): `docs/CICD.md`. Deploy no Render: `docs/RENDER.md` + `render.yaml`.
- Passo a passo completo (GitHub → CI → Render): `docs/PASSO_A_PASSO_DEPLOY.md`.
