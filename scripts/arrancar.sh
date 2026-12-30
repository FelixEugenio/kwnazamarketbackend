#!/bin/sh
# Arranque no Render: 1) base de dados, 2) índices de desempenho, 3) API.
set -e
if [ -d prisma/migrations ]; then
  npx prisma migrate deploy
else
  echo "AVISO: sem prisma/migrations; a usar db push (apenas aceitável no 1.o deploy)"
  npx prisma db push --skip-generate
fi
npx prisma db execute --file prisma/sql/indices-desempenho.sql --schema prisma/schema.prisma
exec node dist/server.js
