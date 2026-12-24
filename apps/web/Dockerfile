# syntax=docker/dockerfile:1.7
# Zornavo web (tinglovchi ilovasi) — production image.
# Build konteksti: repozitoriy ildizi.
#   docker build -f apps/web/Dockerfile -t zornavo-web .
#
# Bitta image staging va production uchun: API manzili va boshqa ommaviy sozlamalar
# konteyner ishga tushganda muhit o'zgaruvchilaridan o'qiladi (src/lib/runtime-config.ts):
#   NEXT_PUBLIC_API_URL, API_INTERNAL_URL, NEXT_PUBLIC_SITE_URL, NEXT_PUBLIC_CDN_URL,
#   NEXT_PUBLIC_TURNSTILE_SITE_KEY, NEXT_PUBLIC_GOOGLE_CLIENT_ID, NEXT_PUBLIC_TELEGRAM_BOT_NAME,
#   NEXT_PUBLIC_USE_MOCKS (standart: false; productionda true faqat ALLOW_MOCKS_IN_PROD=true bilan).
# Build argumentlari faqat zaxira (runtime qiymat berilmasa) sifatida ishlatiladi.

ARG NODE_IMAGE=node:22-alpine

# ---------------------------------------------------------------- base
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1 \
    CI=1
# pnpm — ildizdagi package.json `packageManager` bilan aynan bir xil versiya. corepack ishlatilmaydi: Node
# image'idagi corepack imzo kalitlari eskirib qolsa `corepack prepare` "Cannot find matching keyid" bilan yiqiladi.
RUN npm install -g pnpm@10.28.0
WORKDIR /app

# ---------------------------------------------------------------- prune
# Faqat @zornavo/web va uning workspace bog'liqliklarini ajratib olamiz (keshni yaxshilaydi).
FROM base AS pruner
COPY . .
RUN pnpm dlx turbo@^2 prune @zornavo/web --docker

# ---------------------------------------------------------------- build
FROM base AS builder
# Avval faqat manifestlar — kodni o'zgartirish bog'liqliklar qatlamini buzmaydi
COPY --from=pruner /app/out/json/ ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
COPY --from=pruner /app/out/full/ ./
# turbo prune ildizdagi umumiy TS sozlamasini olib kelmaydi
COPY --from=pruner /app/tsconfig.base.json ./tsconfig.base.json

ARG NEXT_PUBLIC_API_URL=https://api.zornavo.com
ARG NEXT_PUBLIC_SITE_URL=https://zornavo.com
ARG NEXT_PUBLIC_USE_MOCKS=false
# Mock qatlami production image'ga kirmaydi. Faqat demo stend uchun: --build-arg ALLOW_MOCKS_IN_PROD=true
# (ishga tushishda ham NEXT_PUBLIC_USE_MOCKS=true + ALLOW_MOCKS_IN_PROD=true kerak; aks holda server rad etadi).
ARG ALLOW_MOCKS_IN_PROD=false
ARG GIT_SHA=dev
# Xatolarni kuzatish (brauzer): DSN build vaqtida kodga va CSP connect-src ga yoziladi. Bo'sh — o'chiq.
ARG NEXT_PUBLIC_SENTRY_DSN=
ARG NEXT_PUBLIC_SENTRY_ENVIRONMENT=production
ENV NODE_ENV=production \
    NEXT_PUBLIC_SENTRY_DSN=${NEXT_PUBLIC_SENTRY_DSN} \
    NEXT_PUBLIC_SENTRY_ENVIRONMENT=${NEXT_PUBLIC_SENTRY_ENVIRONMENT} \
    NEXT_PUBLIC_SENTRY_RELEASE=${GIT_SHA} \
    NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} \
    NEXT_PUBLIC_USE_MOCKS=${NEXT_PUBLIC_USE_MOCKS} \
    ALLOW_MOCKS_IN_PROD=${ALLOW_MOCKS_IN_PROD}

RUN pnpm --filter @zornavo/shared --filter @zornavo/brand build \
 && pnpm --filter @zornavo/web build

# ---------------------------------------------------------------- runtime
FROM ${NODE_IMAGE} AS runner
ARG GIT_SHA=dev
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    TZ=Asia/Tashkent \
    GIT_SHA=${GIT_SHA} \
    NEXT_PUBLIC_USE_MOCKS=false
WORKDIR /app

# npm/npx/corepack ish vaqtida kerak emas: Node image'iga qo'shilgan npm ichidagi bog'liqliklar (masalan cross-spawn)
# Trivy'da CRITICAL beradi va hujum yuzasini kengaytiradi — runtime image'dan olib tashlaymiz.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

# Root bo'lmagan foydalanuvchi (CI shuni tekshiradi)
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs

# Next.js standalone: server.js + minimal node_modules; statik fayllar alohida ko'chiriladi
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public

# ISR/rasm keshi. Production'da read-only root FS bo'lgani uchun bu yerga tmpfs ulanadi.
RUN mkdir -p /app/apps/web/.next/cache && chown -R nextjs:nodejs /app/apps/web/.next/cache

USER nextjs:nodejs
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "apps/web/server.js"]
