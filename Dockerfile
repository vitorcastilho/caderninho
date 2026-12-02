# Versão do Node: a mesma do .nvmrc e do engines.node (teste em scripts/container-parity.test.ts).
# Imagem Debian (glibc), não Alpine: binários nativos (SWC, @tailwindcss/oxide, lightningcss).
ARG NODE_VERSION=26
FROM node:${NODE_VERSION}-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# Usuário node (UID 1000): arquivos criados no volume montado não ficam de root.
RUN chown node:node /app
USER node

FROM base AS deps
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci

FROM deps AS dev
# Código montado como volume pelo compose; node_modules e .next ficam em volumes do
# container, e o .next é criado aqui para o volume nascer gravável pelo usuário node.
RUN mkdir -p .next
EXPOSE 3000
CMD ["npx", "next", "dev", "-H", "0.0.0.0", "-p", "3000"]

FROM deps AS builder
COPY --chown=node:node . .
# O next build importa o client do banco, que exige DATABASE_URL; nada conecta no build.
# O valor fica no histórico da imagem (docker history): nunca passar URL real por --build-arg.
ARG DATABASE_URL=postgresql://postgres.pooler-dev:postgres@supabase_pooler_caderninho:6543/postgres
RUN npm run build

# Herda o builder com as devDependencies: o next.config.ts importa scripts/lib/migrate-env,
# que usa o dotenv (devDependency).
FROM builder AS prod
ENV NODE_ENV=production
EXPOSE 3000
CMD ["npx", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
