#!/bin/sh
# Ilovalararo smoke e2e (docs/E2E.md): API (test bazasi, seed) + worker + web + studio + admin, Playwright.
# Kerak: TEST_DATABASE_URL (*_test baza — TOZALANADI), TEST_REDIS_URL, Chromium (Playwright).
# SMOKE_SKIP_BUILD=1 — build'larni o'tkazib yuborish; SMOKE_BUILD_CONCURRENCY (standart 1 — xotira uchun ketma-ket).
set -eu
cd "$(dirname "$0")/.."
: "${TEST_DATABASE_URL:?TEST_DATABASE_URL kerak (*_test baza)}"
: "${TEST_REDIS_URL:?TEST_REDIS_URL kerak}"
if [ "${SMOKE_SKIP_BUILD:-0}" != "1" ]; then
  pnpm exec turbo run build --env-mode=loose --concurrency="${SMOKE_BUILD_CONCURRENCY:-1}" \
    --filter=@zornavo/worker --filter=@zornavo/web --filter=@zornavo/studio --filter=@zornavo/admin
fi
exec pnpm --filter @zornavo/web exec playwright test -c playwright.smoke.config.ts "$@"
