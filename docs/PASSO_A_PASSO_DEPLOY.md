# Do computador ao Render, passo a passo (GitHub + GitHub Actions + Render)

**Estado honesto:** nada disto foi executado por mim (não tenho acesso à tua conta GitHub nem Render). O `ci.yml` e o `render.yaml` foram escritos segundo a documentação e validados só como YAML. Espera pequenos acertos; quando um passo falhar, copia a mensagem completa e envia-a.

Tempo estimado: 1 a 2 horas na primeira vez. Comandos para **Windows PowerShell**, dentro da pasta do projeto (a que tem `package.json`, `Dockerfile` e `render.yaml`).

Visão geral: *tu → git push → GitHub → CI (Actions) verde → Render constrói e publica → API online.*

---

## PARTE A: Contas e ferramentas

**A1. Instalar (se ainda não tens)**
- Node.js 22 LTS: https://nodejs.org → instalador Windows.
- Git: https://git-scm.com/download/win
- Docker Desktop (já tens).

Confirma no PowerShell:
```powershell
node --version     # v22.x
npm --version
git --version
docker --version
```

**A2. Criar contas**
1. GitHub: https://github.com/signup
2. Render: https://dashboard.render.com/register → "Sign up with GitHub" (facilita a ligação).

**A3. Configurar o Git (uma vez)**
```powershell
git config --global user.name "O Teu Nome"
git config --global user.email "felixmacarenco@gmail.com"
```
(usa o email da tua conta GitHub).

---

## PARTE B: Preparar o projeto no teu PC

**B1. Abrir a pasta certa**
```powershell
cd "C:\Users\Felix Eugenio Mavila\Downloads\kwanzamarket-backend\kwanzamarket-backend"
dir
```
Deves ver `package.json`, `Dockerfile`, `render.yaml`, `docker-compose.yml`, pastas `src`, `prisma`, `docs`. Se estiveres numa pasta com outra pasta dentro, entra nessa.

**B2. Instalar dependências** (gera o `package-lock.json`)
```powershell
npm install
```
Pode demorar alguns minutos. Avisos amarelos (`npm warn`) são normais; `npm error` não.

**B3. Verificar que compila e passa os testes unitários**
```powershell
npm run typecheck
npm run test:unit
```
Se aparecerem erros `error TS...` ou testes vermelhos, **para aqui** e envia-me a saída: é melhor corrigir antes do GitHub.

**B4. Gerar a migração inicial da base de dados**
```powershell
docker compose up -d db
'CREATE DATABASE kwanzamarket_migracao;' | docker compose exec -T db psql -U kwanza -d postgres
$env:DATABASE_URL="postgresql://kwanza:kwanza@localhost:5432/kwanzamarket_migracao?schema=public"
npm run migrate:init
```
Resultado esperado: pasta `prisma\migrations\<data>_init\migration.sql` (com muitos `CREATE TABLE`) e `prisma\migrations\migration_lock.toml`.
```powershell
dir prisma\migrations
```

**B5. (Opcional mas recomendado) Testar a app localmente uma vez**
```powershell
docker compose up --build -d db redis migrate api worker
docker compose ps
```
`api` deve ficar `healthy`. Abre http://localhost:4000/ready. Depois: `docker compose down`.

---

## PARTE C: Enviar o projeto para o GitHub

**C1. Criar o repositório vazio**
1. https://github.com/new
2. *Repository name:* `kwanzamarket-backend`
3. Escolhe **Private** (recomendado).
4. **Não** marques "Add a README", ".gitignore" nem licença (tem de ficar vazio).
5. **Create repository**. Guarda o endereço que aparece, tipo `https://github.com/<o-teu-utilizador>/kwanzamarket-backend.git`.

**C2. Verificar o que vai para o Git**
```powershell
git init
git add .
git status
```
Confirma na lista:
- **Aparece:** `render.yaml`, `Dockerfile`, `package.json`, `package-lock.json`, `prisma/migrations/...`, `.github/workflows/ci.yml`, `src/...`
- **NÃO pode aparecer:** `.env`, `node_modules`, `dist`.

Se aparecer `.env` ou `node_modules`, **para** e diz-me (o `.gitignore` já os exclui; não deve acontecer).

**C3. Primeiro commit e envio**
```powershell
git commit -m "Projeto inicial KwanzaMarket backend"
git branch -M main
git remote add origin https://github.com/<o-teu-utilizador>/kwanzamarket-backend.git
git push -u origin main
```
Na primeira vez abre-se uma janela do browser a pedir login no GitHub (Git Credential Manager): autoriza. Se pedir utilizador/palavra-passe na consola, a "palavra-passe" é um **Personal Access Token** (GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic) → permissão `repo`).

**C4. Confirmar**: abre a página do repositório no GitHub: devem aparecer os ficheiros.

---

## PARTE D: GitHub Actions (o CI)

O push da Parte C já disparou o CI automaticamente.

**D1. Ver a execução**
1. No repositório, separador **Actions**.
2. Clica na execução mais recente, chamada **CI** (com o texto do teu commit).
3. Vês 4 trabalhos (*jobs*):
   - **Tipos e testes unitários**
   - **Testes de integração e e2e (PostgreSQL)**
   - **A imagem Docker constrói**
   - **Auditoria de dependências (npm audit)**: informativo; pode ficar com aviso sem bloquear.
4. Cada um fica 🟡 (a correr) → ✅ (passou) ou ❌ (falhou). Demora ~5 a 12 min.

**D2. Se algum falhar (é provável nos testes, na 1.ª vez)**
1. Clica no job vermelho → clica no passo vermelho → copia as últimas ~40 linhas do log.
2. Envia-me: o nome do job, o nome do passo e o log. Eu digo-te se é erro do teste ou da aplicação e corrijo.
3. Corrigido o código, repete: 
```powershell
git add .
git commit -m "Corrige <o que foi>"
git push
```
O CI corre outra vez sozinho.

**D3. (Recomendado) Proteger o ramo `main`**: Settings → Branches → *Add branch protection rule* (ou *Rulesets*):
- Branch name pattern: `main`
- Marca **Require a pull request before merging**
- Marca **Require status checks to pass before merging** e escolhe `Tipos e testes unitários`, `Testes de integração e e2e (PostgreSQL)` e `A imagem Docker constrói` (só aparecem depois de o CI ter corrido pelo menos uma vez).

Assim, nada chega a `main` (e portanto ao Render) sem o CI passar.

> Não precisas de configurar segredos no GitHub: o deploy é feito pelo Render, não pelo Actions.

---

## PARTE E: Deploy no Render

Só avança quando o CI da Parte D estiver ✅ (o Render está configurado para só fazer deploy de commits cujo CI passou: `autoDeployTrigger: checksPass`).

**E1. Ligar o GitHub ao Render**
1. https://dashboard.render.com
2. **New +** → **Blueprint**.
3. Se pedir, **Connect GitHub** → instala a app do Render → escolhe **Only select repositories** → `kwanzamarket-backend` → **Install**.
4. Seleciona o repositório. Branch: `main`.

**E2. Rever o Blueprint**
O Render lê o `render.yaml` e mostra o que vai criar:
- `kwanzamarket-db` (PostgreSQL), `kwanzamarket-redis` (Key Value) e `kwanzamarket-api` (Web Service Docker), todos em Frankfurt e plano **free**.
Se aparecerem erros de validação do Blueprint aqui, copia-os e envia-me.

**E3. Preencher os valores pedidos**
- `CORS_ORIGINS`: o endereço do teu front-end, por exemplo `https://o-teu-front.vercel.app`. Vários, separados por vírgula. **Nunca `*`.** Se o front-end ainda não está online, usa temporariamente `http://localhost:3000` (podes mudar depois em Environment).
- `APP_URL`: o endereço público do front-end (vai nos botões dos emails). Mesma regra.

**E4. Aplicar**: clica **Deploy Blueprint** (ou *Apply*).

**E5. Acompanhar**
1. Abre o serviço **kwanzamarket-api** → separador **Logs**.
2. O Render: constrói a imagem Docker (5 a 10 min na 1.ª vez), arranca, aplica as migrações e depois inicia a API.
3. Sucesso = no log aparece `API KwanzaMarket iniciada` e o serviço fica **Live** (verde).
4. A base de dados e o Redis aparecem como *Available*.

**E6. Testar**
O endereço da API está no topo da página do serviço (`https://kwanzamarket-api-xxxx.onrender.com`). No browser abre:
- `/health` → resposta simples de vida
- `/ready` → confirma a ligação à base de dados
- `/docs` → documentação das rotas

**E7. Arranque inicial (empresa + administrador)**
O plano gratuito não tem shell, por isso corre-se a partir do teu PC.
1. No Render: **kwanzamarket-db** → **Connections** → copia a **External Database URL**.
2. No PowerShell (substitui `<URL>` pelo copiado; o URL tem de terminar com `?sslmode=require`):
```powershell
docker build --target build -t kz-seed .
docker run --rm -e DATABASE_URL="<URL>?sslmode=require" -e JWT_ACCESS_SECRET="qualquer-texto-com-mais-de-32-caracteres-xxxxxx" -e ADMIN_EMAIL="eu@empresa.ao" -e ADMIN_PASSWORD="UmaSenhaForte-2026" -e EMPRESA_NOME="A Minha Loja" kz-seed npx tsx prisma/seed.ts
```
Deve confirmar a criação. Utilizador: o `ADMIN_EMAIL` que definiste, palavra-passe: `ADMIN_PASSWORD`.

**E8. Testar o login no Insomnia**
Importa `docs/insomnia-kwanzamarket.json`, e no ambiente da coleção muda:
- `baseUrl` = `https://<a-tua-api>.onrender.com/api/v1`
- `rootUrl` = `https://<a-tua-api>.onrender.com`
- `password` = a `ADMIN_PASSWORD`.
Corre **Login**: devolve 200.

---

## PARTE F: O dia a dia depois de estar online

Fluxo para cada alteração:
```powershell
git checkout -b minha-alteracao
# ...edita o código...
git add .
git commit -m "Descrição"
git push -u origin minha-alteracao
```
1. No GitHub abre o **Pull Request**. O CI corre.
2. Com o CI ✅, faz **Merge** para `main`.
3. O Render deteta o novo commit, espera pelo CI de `main` e faz deploy sozinho.
4. Acompanha em Render → serviço → **Events/Logs**.

**Reverter:** Render → kwanzamarket-api → **Events** → num deploy anterior bem sucedido → **Rollback**. (Atenção: as migrações da base de dados **não** revertem.)

**Alterar o schema da base de dados:** edita o `prisma/schema.prisma` → `npm run prisma:migrate:dev -- --name descricao` (contra uma base local) → faz commit da pasta nova em `prisma/migrations`. O Render aplica-a no arranque (`migrate deploy`).

---

## PARTE G: Depois do primeiro deploy: não te esqueças

1. **Restringir o acesso externo à base de dados** (aberto só para o seed): Render → kwanzamarket-db → **Access Control** → remove `0.0.0.0/0` ou limita ao teu IP.
2. **Limites do plano gratuito:**
   - A API adormece após 15 min sem tráfego (1.º pedido demora ~1 min) e **não envia emails enquanto dorme**.
   - A base de dados gratuita **expira 30 dias depois de criada** e não tem backups: **não uses dados reais**.
   - O Redis gratuito perde dados ao reiniciar.
   Para uso real, passa a API e a base de dados a planos pagos no painel.
3. **Cloudinary real** (imagens): Render → API → **Environment** → adiciona `IMAGE_STORAGE=cloudinary`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
4. **Email real:** `EMAIL_PROVIDER=http`, `EMAIL_HTTP_URL`, `EMAIL_HTTP_TOKEN`, `EMAIL_FROM` (fornecedor por API HTTP; o Render bloqueia SMTP).
5. **Sentry (opcional):** `SENTRY_DSN` e `SENTRY_ENVIRONMENT=production`.
6. A empresa real e o 1.º administrador criam-se com o arranque inicial (`prisma/seed.ts`, variáveis `ADMIN_*`/`EMPRESA_*`).

---

## PARTE H: Problemas comuns

| Sintoma | O que fazer |
|---|---|
| `git push` pede palavra-passe e recusa | usa um Personal Access Token (passo C3) ou autoriza no browser |
| CI: `npm ci` falha | falta o `package-lock.json` no commit (`git add package-lock.json`) |
| CI vermelho nos testes de integração | envia o log (passo D2) |
| Render: *Blueprint file invalid* | copia o erro; é provável um acerto no `render.yaml` |
| Deploy falha com erro de migração `P3005` | a base já tinha tabelas (criadas com `db push`): apaga a base no Render e refaz o Blueprint, ou diz-me para fazer baseline |
| Log: `Configuração inválida: ...` | falta uma variável (por ex. `CORS_ORIGINS`): define-a em Environment → **Save** → o Render redeploya |
| `/ready` dá erro | a API não liga à base de dados: confirma que a base está *Available* e vê os logs |
| Primeiro pedido demora ~1 min | normal no plano gratuito (a API estava a dormir) |
| Front-end bloqueado ("CORS") | `CORS_ORIGINS` não tem o endereço exato do front-end (com `https://`, sem `/` no fim) |
| Seed: erro de SSL/ligação | confirma `?sslmode=require` no fim do URL e que o acesso externo à base está aberto |

**Ao pedir ajuda, envia sempre:** em que passo estás (ex.: "E5"), o comando ou o job, e a mensagem de erro completa.
