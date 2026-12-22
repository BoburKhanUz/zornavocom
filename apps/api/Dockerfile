# syntax=docker/dockerfile:1.7
# Zornavo API. Build konteksti — repo ildizi:  docker build -f apps/api/Dockerfile -t zornavo-api .
# Migratsiya (deploy.sh, migrator roli bilan):  docker run --rm -e MIGRATE_DATABASE_URL=... zornavo-api sh scripts/migrate.sh
#   yoki infra standarti:                         npx --no-install prisma migrate deploy

ARG NODE_VERSION=22.12

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true \
    PRISMA_HIDE_UPDATE_MESSAGE=1 CHECKPOINT_DISABLE=1
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

FROM base AS build
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /repo
# 1) Faqat lockfile bilan paketlarni yuklab olish (kesh qatlami)
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch --frozen-lockfile
# 2) Manba va build
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@zornavo/api..."
RUN pnpm --filter @zornavo/shared build && pnpm --filter @zornavo/api build
# 3) Faqat production bog'liqliklari bilan alohida papka; Prisma client + engine'lar (query va schema engine)
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @zornavo/api deploy --legacy --prod /out \
 && cd /out && ./node_modules/.bin/prisma generate --schema prisma/schema.prisma \
 && ./node_modules/.bin/prisma --version

FROM base AS runtime
ENV NODE_ENV=production API_PORT=4000 npm_config_cache=/tmp/.npm npm_config_update_notifier=false
WORKDIR /app
# Fayllar root'ga tegishli va faqat o'qish uchun; jarayon root bo'lmagan `node` (uid 1000) foydalanuvchida.
COPY --from=build /out /app
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.API_PORT||4000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["sh", "/app/scripts/docker-entrypoint.sh"]
CMD ["node", "dist/main.js"]
