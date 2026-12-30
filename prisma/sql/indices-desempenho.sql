-- Índices de desempenho que o Prisma não consegue descrever no schema.prisma (GIN/trigram).
-- Idempotente: pode correr várias vezes. Aplicado automaticamente pelo serviço "migrate" do docker-compose
-- (npx prisma db execute --file prisma/sql/indices-desempenho.sql). Em produção com migrações versionadas,
-- copie estas instruções para uma migração (e use CREATE INDEX CONCURRENTLY fora de transação).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Pesquisa de produtos por nome/código/código de barras usa ILIKE '%texto%' / LIKE '%texto%':
-- sem trigram faz varrimento completo da tabela em cada pesquisa.
CREATE INDEX IF NOT EXISTS "Product_name_trgm_idx" ON "Product" USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Product_code_trgm_idx" ON "Product" USING gin (code gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "ProductBarcode_barcode_trgm_idx" ON "ProductBarcode" USING gin (barcode gin_trgm_ops);

-- Listagem de produtos de uma empresa ordenada por nome (evita ordenar tudo em memória).
CREATE INDEX IF NOT EXISTS "Product_companyId_name_idx" ON "Product" ("companyId", name);

-- Verificação de sessão em CADA pedido autenticado (familyId + userId + não revogado).
CREATE INDEX IF NOT EXISTS "RefreshToken_family_user_ativo_idx" ON "RefreshToken" ("familyId", "userId") WHERE "revokedAt" IS NULL;

ANALYZE "Product";
ANALYZE "ProductBarcode";
