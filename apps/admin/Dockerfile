# syntax=docker/dockerfile:1.7
# Zornavo admin paneli — Next.js standalone production image.
# Build (repo ildizidan): docker build -f apps/admin/Dockerfile -t zornavo/admin .
# API manzili ishga tushishda o'qiladi (API_URL, CDN_URL, TURNSTILE_SITE_KEY, USE_MOCKS — standart false),
# shuning uchun bitta image staging va production'ga xizmat qiladi.
ARG NODE_VERSION=22-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
# pnpm — ildizdagi package.json `packageManager` bilan aynan bir xil versiya. corepack ishlatilmaydi: Node
# image'idagi corepack imzo kalitlari eskirib qolsa `corepack prepare` "Cannot find matching keyid" bilan yiqiladi.
RUN npm install -g pnpm@10.28.0 && apk add --no-cache libc6-compat
WORKDIR /app

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json turbo.json tsconfig.base.json ./
# package.json -> pnpm.patchedDependencies: patch fayllarisiz `pnpm install` ENOENT bilan to'xtaydi.
COPY patches ./patches
COPY packages/shared/package.json packages/shared/
COPY packages/brand/package.json packages/brand/
COPY packages/panel-ui/package.json packages/panel-ui/
COPY apps/admin/package.json apps/admin/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @zornavo/admin...

FROM deps AS build
COPY packages/shared packages/shared
COPY packages/brand packages/brand
COPY packages/panel-ui packages/panel-ui
COPY apps/admin apps/admin
# Mock qatlami production image'ga kirmaydi. Faqat demo stend image'i uchun: --build-arg ALLOW_MOCKS_IN_PROD=true
# (ishga tushishda ham USE_MOCKS=true + ALLOW_MOCKS_IN_PROD=true kerak; aks holda server rad etadi).
ARG ALLOW_MOCKS_IN_PROD=false
ENV ALLOW_MOCKS_IN_PROD=${ALLOW_MOCKS_IN_PROD}
# Xatolarni kuzatish (brauzer): DSN build vaqtida kodga va CSP connect-src ga yoziladi. Bo'sh — o'chiq.
ARG NEXT_PUBLIC_SENTRY_DSN=
ARG NEXT_PUBLIC_SENTRY_ENVIRONMENT=production
ARG GIT_SHA=dev
ENV NEXT_PUBLIC_SENTRY_DSN=${NEXT_PUBLIC_SENTRY_DSN} NEXT_PUBLIC_SENTRY_ENVIRONMENT=${NEXT_PUBLIC_SENTRY_ENVIRONMENT} NEXT_PUBLIC_SENTRY_RELEASE=${GIT_SHA}
RUN pnpm --filter @zornavo/admin... build

FROM node:${NODE_VERSION} AS runner
# npm/npx/corepack ish vaqtida kerak emas: Node image'iga qo'shilgan npm ichidagi bog'liqliklar (masalan cross-spawn)
# Trivy'da CRITICAL beradi va hujum yuzasini kengaytiradi — runtime image'dan olib tashlaymiz.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 USE_MOCKS=false PORT=3002 HOSTNAME=0.0.0.0
WORKDIR /app
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs
COPY --from=build --chown=nextjs:nodejs /app/apps/admin/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/apps/admin/.next/static ./apps/admin/.next/static
COPY --from=build --chown=nextjs:nodejs /app/apps/admin/public ./apps/admin/public
RUN mkdir -p /app/apps/admin/.next/cache && chown -R nextjs:nodejs /app/apps/admin/.next/cache
USER nextjs
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3002/health >/dev/null || exit 1
CMD ["node", "apps/admin/server.js"]
