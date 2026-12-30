# Deploy no Render

**Estado honesto:** o `render.yaml` foi escrito com base na documentação oficial do Render ([Blueprint YAML](https://render.com/docs/yaml-spec), [Free](https://render.com/docs/free)), mas **nunca foi aplicado** numa conta real. Espere pequenos acertos no primeiro deploy; cole-me os logs do Render se falhar.

## O que o `render.yaml` cria (região Frankfurt)

| Recurso | Tipo | Notas |
|---|---|---|
| `kwanzamarket-api` | Web Service (Docker) | corre o `Dockerfile`; antes de arrancar aplica migrações e índices; `/ready` como health check; o **worker de notificações corre dentro da API** (`WORKER_EMBEDDED=true`) |
| `kwanzamarket-db` | PostgreSQL | ligado por `DATABASE_URL` |
| `kwanzamarket-redis` | Key Value (Redis) | ligado por `REDIS_URL`; cache, rate limit e fila de emails |

Tudo em plano **free** para testar. Limites do Free (confirme em https://render.com/docs/free):
- a API **adormece após 15 min sem tráfego** (o 1.º pedido a seguir demora ~1 min) e, enquanto dorme, **não envia emails/notificações**;
- o **PostgreSQL gratuito expira 30 dias após a criação** (1 GB, sem backups): serve para demonstrar, **nunca para dados reais**;
- o Key Value gratuito perde os dados quando reinicia;
- não há workers, cron jobs nem shell.

**Para uso real:** mude no painel o web service e a base de dados para planos pagos (a base de dados paga tem backups). Aí a API deixa de adormecer e pode separar o worker.

## Antes de começar

1. Projeto num **repositório GitHub** (a pasta com `package.json` e `render.yaml` na raiz).
2. Faça commit do `package-lock.json` (`npm install` gera-o).
3. **Gere e faça commit da migração inicial** (`npm run migrate:init`, ver `docs/MIGRACOES.md`). Sem ela, o 1.º deploy usa `db push` (aceitável só no início; o log mostra um AVISO). Depois de gerar migrações, o arranque passa a usar `migrate deploy` sozinho.

## Passo a passo

1. Em https://dashboard.render.com → **New → Blueprint** → ligue o GitHub e escolha o repositório. O Render lê o `render.yaml`.
2. O Render pede os valores marcados `sync: false`:
   - `CORS_ORIGINS`: o endereço do seu front-end (ex.: `https://meu-front.vercel.app`; vários separados por vírgula; **não use `*`**).
   - `APP_URL`: o endereço público do front-end (usado nos links dos emails).
   - (`SENTRY_DSN` é opcional e não é pedido: se quiser o Sentry, adicione-o depois em **Environment**, com `SENTRY_ENVIRONMENT=production`.)
3. Clique **Apply**. O Render cria a base de dados, o Redis e a API, constrói a imagem Docker e arranca.
4. Acompanhe em **kwanzamarket-api → Logs**. Sucesso = `API KwanzaMarket iniciada` e o serviço "Live".
5. Teste: `https://kwanzamarket-api.onrender.com/ready` (o URL exato está no topo do serviço) e `/docs`.
6. O `JWT_ACCESS_SECRET` é gerado pelo Render (não precisa de o criar).

## Dados iniciais (seed)

O Free não tem shell. Corra o seed **a partir do seu computador** contra a base de dados do Render:

1. No Render: **kwanzamarket-db → Connections → External Database URL** (copie).
2. No PowerShell, dentro da pasta do projeto (usa `?sslmode=require` no fim do URL):
```powershell
docker build --target build -t kz-seed .
docker run --rm -e DATABASE_URL="<External Database URL>?sslmode=require" -e JWT_ACCESS_SECRET="qualquer-texto-com-mais-de-32-caracteres-xxxxxx" -e ADMIN_EMAIL="eu@empresa.ao" -e ADMIN_PASSWORD="UmaSenhaForte-2026" -e EMPRESA_NOME="A Minha Loja" kz-seed npx tsx prisma/seed.ts
```
Isto cria a **sua empresa**, a loja, as taxas base e o administrador (`ADMIN_EMAIL`/`ADMIN_PASSWORD`). Não cria dados de exemplo.

O arranque inicial é idempotente: se a empresa já existir, não cria nada em duplicado.

## Variáveis e segurança

- Todas as variáveis do `.env.example` podem ser definidas no painel (Environment). Para **Cloudinary real**: `IMAGE_STORAGE=cloudinary`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`. Para email real: `EMAIL_PROVIDER=http` + variáveis do fornecedor (o Render Free bloqueia SMTP nas portas 25/465/587; use um fornecedor por API HTTP).
- `MULTICAIXA_MODE=real` é recusado pela aplicação em produção.
- Nunca ponha segredos no `render.yaml` nem no Git.
- O acesso externo à base de dados está aberto por omissão para permitir o seed; depois do seed, restrinja-o no painel da base de dados (Access Control) ao seu IP ou feche-o.

## Atualizações (CI/CD)

- O `render.yaml` usa `autoDeployTrigger: checksPass`: o Render só faz deploy de um commit quando os checks do GitHub (o CI de `.github/workflows/ci.yml`) passam. Para exigir o CI nas PRs, ative *branch protection* em `main`.
- Cada push para `main` com CI verde → novo deploy automático. Para reverter: Render → serviço → **Events/Deploys** → *Rollback* a um deploy anterior (as migrações da base de dados **não** revertem; ver `docs/MIGRACOES.md`).
- Não há deploy por SSH nem publicação de imagem no GHCR: o Render constrói a imagem a partir do repositório.

## Testes de carga contra o Render
Evite correr o k6 contra o plano Free (CPU partilhada, adormece, e consome as horas/banda). Use um ambiente pago de teste, e lembre-se de que os limites de pedidos (`RATE_LIMIT_MAX`) têm de ser aumentados só para esse teste.
