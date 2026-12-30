# CI/CD

**Estado honesto:** estes ficheiros foram escritos e a sintaxe YAML validada, mas **nunca correram** (precisam do teu repositório GitHub). Espera pequenos acertos na primeira execução; cola-me os logs do passo que falhar.

O deploy é feito pelo **Render** (ver `docs/RENDER.md`). O GitHub Actions faz só a **integração contínua (CI)**.

## O que existe

| Ficheiro | Quando corre | O que faz |
|---|---|---|
| `.github/workflows/ci.yml` | cada pull request e push para `main` | valida o schema Prisma, `typecheck`, testes unitários; testes de integração e e2e com PostgreSQL real; verifica que a imagem Docker constrói e que o `docker-compose.yml` é válido; `npm audit` (informativo) |
| `.github/dependabot.yml` | semanal | PRs de atualização de npm, Docker e Actions |
| `render.yaml` | ao criar/atualizar o Blueprint | descreve a API, a base de dados e o Redis no Render; `autoDeployTrigger: checksPass` só faz deploy quando o CI passa |

Fluxo: *pull request → CI verde → merge em `main` → o Render faz deploy automático.*

## Pré-requisitos
1. Repositório GitHub com o projeto na raiz.
2. Commit do `package-lock.json` (`npm install` gera-o); com ele o CI usa `npm ci`.
3. Commit da migração inicial (`npm run migrate:init`, ver `docs/MIGRACOES.md`).
4. Settings → Branches → *branch protection* em `main`: exigir PR e que os jobs `Tipos e testes unitários`, `Testes de integração e e2e (PostgreSQL)` e `A imagem Docker constrói` passem.

## Notas
- Os testes de integração/e2e correm numa base PostgreSQL **descartável** dentro do CI; nunca apontam para dados reais.
- Os testes de carga (k6) **não** correm no CI (precisam de hardware dedicado para serem comparáveis).
- Não há análise de vulnerabilidades da imagem (ex.: Trivy) nem assinatura de imagens; podem ser acrescentadas.
