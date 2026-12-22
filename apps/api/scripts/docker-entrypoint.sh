#!/bin/sh
# API konteyneri. Production'da migratsiyalarni deploy.sh alohida (migrator roli bilan) bajaradi, shuning
# uchun bu yerda faqat MIGRATE_DATABASE_URL berilgan yoki RUN_MIGRATIONS=true bo'lsa ishga tushadi
# (lokal/staging docker compose qulayligi uchun). Ilova roli DDL huquqiga ega emas.
set -eu
case "${RUN_MIGRATIONS:-auto}" in
  true) sh /app/scripts/migrate.sh ;;
  auto) if [ -n "${MIGRATE_DATABASE_URL:-}" ]; then sh /app/scripts/migrate.sh; fi ;;
  *) ;;
esac
exec "$@"
