# ---- Fase de build ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
# openssl é necessário ao motor do Prisma
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY tsconfig.json tsconfig.build.json ./
COPY prisma ./prisma
COPY src ./src
RUN npx prisma generate && npm run build

# ---- Imagem final (sem devDependencies) ----
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi
COPY prisma ./prisma
RUN npx prisma generate
COPY --from=build /app/dist ./dist
# Script de arranque usado pelo Render (migrações + índices + API). O sed remove CRLF caso o ficheiro tenha sido gravado no Windows.
COPY scripts/arrancar.sh ./arrancar.sh
RUN sed -i 's/\r$//' ./arrancar.sh
# Corre como utilizador sem privilégios
USER node
EXPOSE 4000
# A API aplica as migrações no arranque do compose (ver docker-compose.yml); o worker usa o mesmo código.
CMD ["node", "dist/server.js"]
