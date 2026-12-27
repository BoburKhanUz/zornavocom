# syntax=docker/dockerfile:1.7
# Zornavo worker (BullMQ). Build konteksti — repo ildizi:  docker build -f apps/worker/Dockerfile -t zornavo-worker .
#
# Ish vaqtida: root bo'lmagan `node` foydalanuvchi, faqat o'qiladigan root FS (compose: read_only: true),
# vaqtinchalik fayllar faqat WORK_DIR (/work — volume yoki tmpfs) va /tmp (tmpfs) da.
# ClamAV (docs/CLAMAV.md), ikki rejim — ikkalasida ham har fayl tekshiriladi (fail closed):
#   CLAMAV_MODE=daemon (standart): clamd alohida konteynerda (compose → `clamav`), INSTREAM TCP 3310, CLAMAV_HOST majburiy;
#   CLAMAV_MODE=ondemand: shu image'dagi clamd/freshclam (Debian clamav 1.4 LTS) worker ichida faqat skan kerak bo'lganda
#   ishga tushadi va bo'sh turganda to'xtaydi; imzolar CLAMAV_DB_DIR (/var/lib/clamav, volume) ga yangilanadi.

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
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
# Lockfile'dagi patchedDependencies (package.json -> pnpm.patchedDependencies) patch fayllarisiz `pnpm fetch`
# ERR_PNPM_PATCH_NOT_FOUND bilan to'xtaydi.
COPY patches ./patches
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch --frozen-lockfile
COPY . .
# Worker API manbasidan (Prisma, sozlamalar, SMS, shifrlash, UsersService) foydalanadi: API bog'liqliklari ham
# o'rnatiladi (faqat build vaqtida tiplar uchun); ishga tushirishda faqat worker'ning prod bog'liqliklari.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@zornavo/worker..." --filter "@zornavo/api"
RUN pnpm --filter @zornavo/shared build && pnpm --filter @zornavo/brand build && pnpm --filter @zornavo/worker build
# allow-unused-patches: ildizdagi mobil patch bu yerda ishlatilmaydi (aks holda ERR_PNPM_UNUSED_PATCH).
# hadolint ignore=DL3003
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @zornavo/worker deploy --legacy --prod --config.allow-unused-patches=true /out \
 && mkdir -p /out/prisma /out/sql \
 && cp apps/api/prisma/schema.prisma /out/prisma/schema.prisma \
 && cp apps/api/prisma/sql/ensure-partitions.sql /out/sql/ensure-partitions.sql \
 && rm -rf /out/dist && cp -r apps/worker/dist /out/dist \
 && cd /out && /repo/apps/worker/node_modules/.bin/prisma generate --schema prisma/schema.prisma \
 && rm -rf node_modules/.pnpm/prisma@* node_modules/.pnpm/@prisma+config@* node_modules/.pnpm/@prisma+engines@* \
           node_modules/.pnpm/@prisma+fetch-engine@* node_modules/.pnpm/effect@* node_modules/.pnpm/deepmerge-ts@* \
           node_modules/.pnpm/c12@* node_modules/.bin/prisma \
 && node -e "require('/out/node_modules/@prisma/client')" \
 && rm -f /out/node_modules/.modules.yaml /out/node_modules/.pnpm-workspace-state*.json \
 && mv /out/node_modules /out-modules

FROM base AS runtime
# npm/npx/corepack ish vaqtida kerak emas: Node image'iga qo'shilgan npm ichidagi bog'liqliklar (masalan cross-spawn)
# Trivy'da CRITICAL beradi va hujum yuzasini kengaytiradi — runtime image'dan olib tashlaymiz.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
SHELL ["/bin/bash", "-o", "pipefail", "-c"]
# ffmpeg/ffprobe (AAC, libx264, libwebp, loudnorm, chromaprint muxer), fpcalc (Chromaprint), DejaVu (PDF: o'zbek lotin/kirill),
# clamd + freshclam (CLAMAV_MODE=ondemand). Paketning tizim xizmatlari (cron/logrotate, /etc/clamav sozlamalari) ishlatilmaydi:
# worker clamd.conf/freshclam.conf ni ish vaqtida /tmp ga yozadi. /var/lib/clamav — `node` ga tegishli (yangi volume shu
# egalikni oladi), imzo bazasi image'ga kiritilmaydi (birinchi skan oldidan freshclam yuklaydi).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg libchromaprint-tools fonts-dejavu-core clamav-daemon clamav-freshclam \
 && rm -rf /var/lib/apt/lists/* /var/lib/clamav/* /var/log/clamav/* \
 && ffmpeg -hide_banner -muxers 2>/dev/null | grep chromaprint >/dev/null \
 && clamd --version >/dev/null && freshclam --version >/dev/null \
 && mkdir -p /work /var/lib/clamav && chown node:node /work /var/lib/clamav
ENV NODE_ENV=production WORK_DIR=/work WORKER_METRICS_PORT=9464 \
    FFMPEG_PATH=/usr/bin/ffmpeg FFPROBE_PATH=/usr/bin/ffprobe FPCALC_PATH=/usr/bin/fpcalc \
    CLAMD_PATH=/usr/sbin/clamd FRESHCLAM_PATH=/usr/bin/freshclam CLAMAV_DB_DIR=/var/lib/clamav \
    PDF_FONT_REGULAR=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf PDF_FONT_BOLD=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf \
    ENSURE_PARTITIONS_SQL=/app/sql/ensure-partitions.sql \
    npm_config_cache=/tmp/.npm npm_config_update_notifier=false
WORKDIR /app
# Fayllar root'ga tegishli va faqat o'qish uchun; jarayon `node` (uid 1000).
# node_modules alohida qatlam: bog'liqliklar o'zgarmasa uning tarkibi ham o'zgarmaydi va server uni qayta yuklab olmaydi
# (deploy vaqtining eng katta qismi shu edi). Kod qatlami kichik. pnpm holat fayllari (ichida sana bor) shu sabab
# o'chiriladi — aks holda qatlam har build'da o'zgarardi.
COPY --from=build /out-modules /app/node_modules
COPY --from=build /out /app
USER node
VOLUME ["/work", "/var/lib/clamav"]
EXPOSE 9464
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.WORKER_METRICS_PORT||9464)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "dist/apps/worker/src/main.js"]
