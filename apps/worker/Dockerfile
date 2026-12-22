# syntax=docker/dockerfile:1.7
# Zornavo worker (BullMQ). Build konteksti — repo ildizi:  docker build -f apps/worker/Dockerfile -t zornavo-worker .
#
# Ish vaqtida: root bo'lmagan `node` foydalanuvchi, faqat o'qiladigan root FS (compose: read_only: true),
# vaqtinchalik fayllar faqat WORK_DIR (/work — volume yoki tmpfs) va /tmp (tmpfs) da.
# ClamAV: clamd alohida konteynerda (infra/prod/docker-compose.yml → `clamav`, imzolar yangilanadi);
# worker unga INSTREAM (TCP 3310) orqali ulanadi — CLAMAV_HOST productionda majburiy (fail closed).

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
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch --frozen-lockfile
COPY . .
# Worker API manbasidan (Prisma, sozlamalar, SMS, shifrlash, UsersService) foydalanadi: API bog'liqliklari ham
# o'rnatiladi (faqat build vaqtida tiplar uchun); ishga tushirishda faqat worker'ning prod bog'liqliklari.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@zornavo/worker..." --filter "@zornavo/api"
RUN pnpm --filter @zornavo/shared build && pnpm --filter @zornavo/brand build && pnpm --filter @zornavo/worker build
# hadolint ignore=DL3003
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @zornavo/worker deploy --legacy --prod /out \
 && mkdir -p /out/prisma /out/sql \
 && cp apps/api/prisma/schema.prisma /out/prisma/schema.prisma \
 && cp apps/api/prisma/sql/ensure-partitions.sql /out/sql/ensure-partitions.sql \
 && rm -rf /out/dist && cp -r apps/worker/dist /out/dist \
 && cd /out && /repo/apps/worker/node_modules/.bin/prisma generate --schema prisma/schema.prisma \
 && rm -rf node_modules/.pnpm/prisma@* node_modules/.pnpm/@prisma+config@* node_modules/.pnpm/@prisma+engines@* \
           node_modules/.pnpm/@prisma+fetch-engine@* node_modules/.pnpm/effect@* node_modules/.pnpm/deepmerge-ts@* \
           node_modules/.pnpm/c12@* node_modules/.bin/prisma \
 && node -e "require('/out/node_modules/@prisma/client')"

FROM base AS runtime
SHELL ["/bin/bash", "-o", "pipefail", "-c"]
# ffmpeg/ffprobe (AAC, libx264, libwebp, loudnorm, chromaprint muxer), fpcalc (Chromaprint), DejaVu (PDF: o'zbek lotin/kirill)
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg libchromaprint-tools fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/* \
 && ffmpeg -hide_banner -muxers 2>/dev/null | grep chromaprint >/dev/null \
 && mkdir -p /work && chown node:node /work
ENV NODE_ENV=production WORK_DIR=/work WORKER_METRICS_PORT=9464 \
    FFMPEG_PATH=/usr/bin/ffmpeg FFPROBE_PATH=/usr/bin/ffprobe FPCALC_PATH=/usr/bin/fpcalc \
    PDF_FONT_REGULAR=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf PDF_FONT_BOLD=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf \
    ENSURE_PARTITIONS_SQL=/app/sql/ensure-partitions.sql \
    npm_config_cache=/tmp/.npm npm_config_update_notifier=false
WORKDIR /app
# Fayllar root'ga tegishli va faqat o'qish uchun; jarayon `node` (uid 1000).
COPY --from=build /out /app
USER node
VOLUME ["/work"]
EXPOSE 9464
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.WORKER_METRICS_PORT||9464)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "dist/apps/worker/src/main.js"]
