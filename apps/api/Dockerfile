# syntax=docker/dockerfile:1.7
# Zornavo API. Build konteksti — repo ildizi:  docker build -f apps/api/Dockerfile -t zornavo-api .
# Ikki target:
#   runtime (standart, oxirgi stage) — ilova. Prisma CLI YO'Q (faqat generatsiya qilingan client + query engine).
#   migrate — Prisma CLI + schema engine bilan, faqat migratsiya uchun:
#     docker build -f apps/api/Dockerfile --target migrate -t zornavo-api-migrate .
#     docker run --rm -e MIGRATE_DATABASE_URL=... zornavo-api-migrate          (CMD: sh scripts/migrate.sh)

# Node 22 LTS joriy minor qatori: bu teg Debian xavfsizlik yangilanishlari bilan qayta yig'ilib turadi (eski 22.12
# tegi endi yangilanmaydi — Debian 12.8 paketlari Trivy'da CRITICAL beradi).
ARG NODE_VERSION=22.24

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true \
    PRISMA_HIDE_UPDATE_MESSAGE=1 CHECKPOINT_DISABLE=1
# `upgrade`: bazaviy image qayta yig'ilishini kutmasdan Debian security tuzatishlari (Trivy CRITICAL -> xato).
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

FROM base AS build
# pnpm — ildizdagi package.json `packageManager` bilan aynan bir xil versiya. corepack ishlatilmaydi: Node
# image'idagi corepack imzo kalitlari eskirib qolsa `corepack prepare` "Cannot find matching keyid" bilan yiqiladi.
RUN npm install -g pnpm@10.28.0 && pnpm --version
WORKDIR /repo
# 1) Faqat lockfile bilan paketlarni yuklab olish (kesh qatlami)
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
# Lockfile'dagi patchedDependencies (package.json -> pnpm.patchedDependencies) patch fayllarisiz `pnpm fetch`
# ERR_PNPM_PATCH_NOT_FOUND bilan to'xtaydi.
COPY patches ./patches
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch --frozen-lockfile
# 2) Manba va build
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@zornavo/api..."
RUN pnpm --filter @zornavo/shared build && pnpm --filter @zornavo/brand build && pnpm --filter @zornavo/api build
# 3) Runtime: faqat production bog'liqliklari. `prisma` CLI devDependency — client'ni build stage'dagi CLI
#    generatsiya qiladi. CLI @prisma/client'ning ixtiyoriy peer'i sifatida baribir tushib qoladi — uni va faqat
#    CLI ishlatadigan paketlarni (config/engines yuklovchi, effect, deepmerge-ts, c12) olib tashlaymiz.
#    allow-unused-patches: ildizdagi patch (react-native-track-player, faqat mobil) bu yerda ishlatilmaydi —
#    `pnpm deploy` aks holda ERR_PNPM_UNUSED_PATCH bilan to'xtaydi.
# hadolint ignore=DL3003
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @zornavo/api deploy --legacy --prod --config.allow-unused-patches=true /out \
 && cd /out && /repo/apps/api/node_modules/.bin/prisma generate --schema prisma/schema.prisma \
 && rm -rf node_modules/.pnpm/prisma@* node_modules/.pnpm/@prisma+config@* node_modules/.pnpm/@prisma+engines@* \
           node_modules/.pnpm/@prisma+fetch-engine@* node_modules/.pnpm/effect@* node_modules/.pnpm/deepmerge-ts@* \
           node_modules/.pnpm/c12@* node_modules/.bin/prisma \
 && node -e "require('/out/node_modules/@prisma/client')" \
 && rm -f /out/node_modules/.modules.yaml /out/node_modules/.pnpm-workspace-state*.json \
 && mv /out/node_modules /out-modules
# 4) Migratsiya: dev bog'liqliklari bilan (lockfile bo'yicha qat'iy versiyalar) — Prisma CLI + schema engine.
# hadolint ignore=DL3003
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @zornavo/api deploy --legacy --config.allow-unused-patches=true /out-migrate \
 && cd /out-migrate && ./node_modules/.bin/prisma generate --schema prisma/schema.prisma \
 && ./node_modules/.bin/prisma --version \
 && rm -f /out-migrate/node_modules/.modules.yaml /out-migrate/node_modules/.pnpm-workspace-state*.json \
 && mv /out-migrate/node_modules /out-migrate-modules

# Ish vaqti uchun umumiy asos (migrate va runtime).
FROM base AS node-runtime
# npm/npx/corepack ish vaqtida kerak emas: Node image'iga qo'shilgan npm ichidagi bog'liqliklar (masalan cross-spawn)
# Trivy'da CRITICAL beradi va hujum yuzasini kengaytiradi — runtime image'dan olib tashlaymiz.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

FROM node-runtime AS migrate
ENV NODE_ENV=production npm_config_cache=/tmp/.npm npm_config_update_notifier=false
WORKDIR /app
# node_modules alohida qatlam: bog'liqliklar o'zgarmasa uning tarkibi ham o'zgarmaydi va server uni qayta yuklab olmaydi
# (deploy vaqtining eng katta qismi shu edi). Kod qatlami kichik. pnpm holat fayllari (ichida sana bor) shu sabab
# o'chiriladi — aks holda qatlam har build'da o'zgarardi.
COPY --from=build /out-migrate-modules /app/node_modules
COPY --from=build /out-migrate /app
# Huquqiy hujjatlar manbasi (scripts/migrate.sh → prisma/seed-legal.ts).
COPY --from=build /repo/docs/legal /app/legal-docs
# Bir martalik boshlang'ich seed (prisma/seed.ts — docs/runbooks/first-deploy.md 7-bosqich) settings registry'ni va
# u import qiladigan modullarni manbadan oladi; paket `files` ro'yxatida src yo'q. Butun src — yangi import qo'shilsa buzilmaydi.
COPY --from=build /repo/apps/api/src /app/src
# Image'da tsconfig.json yo'q: ts-node standart (NodeNext) sozlama bilan TS5109 xatosini beradi — aniq qiymat beriladi.
ENV TS_NODE_COMPILER_OPTIONS='{"module":"CommonJS","moduleResolution":"Node","esModuleInterop":true}'
ENV LEGAL_DOCS_DIR=/app/legal-docs
USER node
ENTRYPOINT []
CMD ["sh", "scripts/migrate.sh"]

FROM node-runtime AS runtime
ENV NODE_ENV=production API_PORT=4000 npm_config_cache=/tmp/.npm npm_config_update_notifier=false
WORKDIR /app
# Fayllar root'ga tegishli va faqat o'qish uchun; jarayon root bo'lmagan `node` (uid 1000) foydalanuvchida.
COPY --from=build /out-modules /app/node_modules
COPY --from=build /out /app
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.API_PORT||4000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["sh", "/app/scripts/docker-entrypoint.sh"]
CMD ["node", "dist/main.js"]
