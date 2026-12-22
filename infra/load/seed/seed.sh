#!/bin/sh
# Yuk sinovi bazasini tayyorlaydi: migratsiyalar → seed.sql → chartlar → tokenlar.
#   LOAD_DATABASE_URL=postgresql://user:pass@host:port/zornavo_load sh infra/load/seed/seed.sh [scale] [tokens]
# Faqat nomi `_load` bilan tugaydigan bazada ishlaydi. API muhit o'zgaruvchilari (JWT_ACCESS_SECRET va h.k.)
# token yaratish va chart qurish uchun kerak — API'ni ishga tushiradigan env fayl bilan bir xil bo'lsin.
set -eu
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
URL="${LOAD_DATABASE_URL:?LOAD_DATABASE_URL kerak}"
SCALE="${1:-1}"
TOKENS="${2:-20000}"
DB=$(printf '%s' "$URL" | sed -E 's#^[^/]*//[^/]*/([^?]*).*#\1#')
case "$DB" in
  *_load) ;;
  *) echo "seed.sh: baza nomi '$DB' — faqat *_load bazalarida ishlaydi" >&2; exit 1 ;;
esac
PSQL_URL=$(printf '%s' "$URL" | sed -E 's#\?.*##')

echo "== migratsiyalar"
(cd "$ROOT/apps/api" && DATABASE_URL="$URL" MIGRATE_DATABASE_URL="$URL" sh scripts/migrate.sh)
echo "== seed.sql (scale=$SCALE) $(date +%T)"
psql "$PSQL_URL" -v ON_ERROR_STOP=1 -v scale="$SCALE" -f "$ROOT/infra/load/seed/seed.sql"
echo "== chartlar (API ChartsService orqali)"
for p in daily weekly monthly; do
  (cd "$ROOT/apps/api" && DATABASE_URL="$URL" node dist/cli/discovery-cli.js charts "$p" | tail -c 300)
done
echo "== tokenlar"
DATABASE_URL="$URL" node "$ROOT/infra/load/seed/tokens.cjs" "$TOKENS"
echo "== tavsiya qo'shnilari (recs.neighbours, 14 kun)"
(cd "$ROOT/apps/api" && DATABASE_URL="$URL" node dist/cli/discovery-cli.js recs 14 | tail -c 200)
