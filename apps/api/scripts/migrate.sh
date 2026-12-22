#!/bin/sh
# Migratsiyalar + oylik partitsiyalar. Migrator ulanishi bilan ishlaydi:
#   MIGRATE_DATABASE_URL (prod: zornavo_migrator, PgBouncer session pool `zornavo_migrate`)
#   bo'lmasa DIRECT_DATABASE_URL, bo'lmasa DATABASE_URL (lokal dev).
# PgBouncer transaction pool (`pgbouncer=true`) orqali migratsiya qilinmaydi (advisory lock, DDL).
set -eu
cd "$(dirname "$0")/.."

URL="${MIGRATE_DATABASE_URL:-${DIRECT_DATABASE_URL:-${DATABASE_URL:-}}}"
if [ -z "$URL" ]; then
  echo "migrate: MIGRATE_DATABASE_URL (yoki DATABASE_URL) berilmagan" >&2
  exit 1
fi
case "$URL" in
  *pgbouncer=true*)
    echo "migrate: transaction pool (pgbouncer=true) URL bilan migratsiya qilinmaydi — MIGRATE_DATABASE_URL bering" >&2
    exit 1
    ;;
esac
export DATABASE_URL="$URL"
export PRISMA_HIDE_UPDATE_MESSAGE=1 CHECKPOINT_DISABLE=1

# Prisma CLI faqat `migrate` image'da (apps/api/Dockerfile --target migrate) yoki dev muhitida bor.
if [ -x ./node_modules/.bin/prisma ]; then
  PRISMA=./node_modules/.bin/prisma
elif command -v prisma >/dev/null 2>&1; then
  PRISMA=prisma
else
  echo "migrate: Prisma CLI topilmadi — runtime image'da CLI yo'q; migratsiya uchun 'migrate' target image'ini ishlating" >&2
  exit 1
fi
$PRISMA migrate deploy
$PRISMA db execute --schema prisma/schema.prisma --file prisma/sql/ensure-partitions.sql

# Huquqiy hujjatlar (docs/legal → contract_templates v1 + statik sahifalar). Idempotent: mavjud versiya/sahifa
# o'zgartirilmaydi — yangi tahrirlar faqat admin panel orqali (30 kunlik qoida). LEGAL_SEED=0 — o'tkazib yuborish.
if [ "${LEGAL_SEED:-1}" = "1" ]; then
  if [ -x ./node_modules/.bin/ts-node ]; then
    ./node_modules/.bin/ts-node --transpile-only prisma/seed-legal.ts
  else
    echo "migrate: ts-node yo'q — huquqiy hujjatlar seed'i o'tkazib yuborildi (pnpm prisma:seed-legal)" >&2
  fi
fi
echo "migrate: tayyor (migratsiyalar + partitsiyalar + huquqiy hujjatlar)"
