#!/bin/sh
# Migratsiyalar + oylik partitsiyalar. Migrator ulanishi bilan ishlaydi:
#   MIGRATE_DATABASE_URL (prod: zornavo_migrator, PgBouncer session pool `zornavo_migrate`)
#   bo'lmasa DIRECT_DATABASE_URL, bo'lmasa DATABASE_URL (faqat lokal dev).
#
# Xavfsizlik: migratsiya HECH QACHON PgBouncer transaction pool orqali o'tmaydi (advisory lock, DDL,
# prisma migrate sessiya holatiga tayanadi). Ilova URL'i endi `pgbouncer=true` siz (prepared statement'lar
# PgBouncer `max_prepared_statements` orqali), shuning uchun tekshiruv URL parametriga emas, manzilga qaraydi:
#   - URL PgBouncer'ga qarasa (port = PGBOUNCER_PORT [6432] yoki host = `pgbouncer`/PGBOUNCER_HOST), bazasi
#     session pool nomlaridan biri bo'lishi shart (MIGRATE_POOL_DBS, standart `zornavo_migrate`).
#     Aks holda (masalan `.../zornavo` — transaction pool) rad etiladi.
#   - NODE_ENV=production bo'lsa MIGRATE_DATABASE_URL majburiy (DATABASE_URL ga — ilova ulanishiga — qaytilmaydi).
#   - Eski `pgbouncer=true` URL ham rad etiladi.
set -eu
cd "$(dirname "$0")/.."

if [ "${NODE_ENV:-}" = "production" ] && [ -z "${MIGRATE_DATABASE_URL:-}" ]; then
  echo "migrate: production'da MIGRATE_DATABASE_URL majburiy (zornavo_migrator, PgBouncer session pool yoki to'g'ridan-to'g'ri PostgreSQL)" >&2
  exit 1
fi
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

# URL'dan host, port va baza nomini ajratish: scheme://[user[:pw]@]host[:port]/db[?params]
rest=${URL#*://}
authority=${rest%%/*}
hostport=${authority##*@}
case "$rest" in
  */*) db=${rest#*/}; db=${db%%\?*} ;;
  *) db="" ;;
esac
case "$hostport" in
  \[*\]:*) host=${hostport%%]*}; host=${host#[}; port=${hostport##*]:} ;;
  \[*\]) host=${hostport#[}; host=${host%]}; port=5432 ;;
  *:*) host=${hostport%:*}; port=${hostport##*:} ;;
  *) host=$hostport; port=5432 ;;
esac
host=$(printf '%s' "$host" | tr '[:upper:]' '[:lower:]')

bouncer_port="${PGBOUNCER_PORT:-6432}"
via_bouncer=0
[ "$port" = "$bouncer_port" ] && via_bouncer=1
for h in pgbouncer ${PGBOUNCER_HOST:-}; do
  [ "$host" = "$(printf '%s' "$h" | tr '[:upper:]' '[:lower:]')" ] && via_bouncer=1
done
if [ "$via_bouncer" = 1 ]; then
  allowed=0
  for d in ${MIGRATE_POOL_DBS:-zornavo_migrate}; do
    [ "$db" = "$d" ] && allowed=1
  done
  if [ "$allowed" != 1 ]; then
    echo "migrate: URL PgBouncer'ga ($host:$port) qaraydi, lekin '$db' session pool emas (ruxsat: ${MIGRATE_POOL_DBS:-zornavo_migrate})." >&2
    echo "migrate: transaction pool orqali migratsiya qilinmaydi — MIGRATE_DATABASE_URL ni session pool yoki to'g'ridan-to'g'ri PostgreSQL'ga bering" >&2
    exit 1
  fi
fi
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
