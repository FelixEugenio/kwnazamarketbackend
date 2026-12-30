# Migrações (Prisma)

**Estado honesto:** a pasta `prisma/migrations/` **ainda não existe** — o Prisma não pôde ser executado onde o projeto foi escrito (sem acesso ao npm). O ficheiro `schema.prisma` está completo; falta gerar a migração inicial **uma vez**:

```bash
npm install
cp .env.example .env              # com um PostgreSQL acessível em DATABASE_URL
npm run migrate:init              # = prisma migrate dev --name init  → cria prisma/migrations/<data>_init/
git add prisma/migrations         # versionar SEMPRE
```
Se `prisma generate`/`migrate` apontar erros no esquema, corrija-os primeiro: o esquema nunca foi validado pelo Prisma.

## Depois

- Alterou o `schema.prisma`? `npm run prisma:migrate:dev -- --name descricao`.
- Produção/CI: `npm run prisma:migrate:deploy` (nunca `migrate dev` nem `db push`).
- O `docker-compose.yml` usa `migrate deploy` se a pasta existir; **só se não existir** (primeira vez) usa `db push` para facilitar o desenvolvimento local. Em produção use sempre migrações.
- SQL à mão usado pelo código: `INSERT … ON CONFLICT` em `DocumentSequence` e `PurchaseCounter` (nomes de tabela = nomes dos modelos; PostgreSQL ≥ 13 por `gen_random_uuid()`).
- Alterações destrutivas (remover colunas): fazer em duas fases (deixar de usar → remover numa migração posterior) e **fazer backup antes**.
