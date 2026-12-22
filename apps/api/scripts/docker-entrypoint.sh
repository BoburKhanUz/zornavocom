#!/bin/sh
# API konteyneri. Production'da migratsiyalarni deploy.sh alohida (migrator roli bilan) bajaradi, shuning
# uchun bu yerda faqat MIGRATE_DATABASE_URL berilgan yoki RUN_MIGRATIONS=true bo'lsa ishga tushadi
# (lokal/staging docker compose qulayligi uchun). Ilova roli DDL huquqiga ega emas.
set -eu
# Runtime image'da Prisma CLI yo'q (Dockerfile `migrate` target'ida bor): `auto` rejimda CLI bo'lmasa o'tkazib yuboriladi.
has_cli() { [ -x /app/node_modules/.bin/prisma ] || command -v prisma >/dev/null 2>&1; }
case "${RUN_MIGRATIONS:-auto}" in
  true) sh /app/scripts/migrate.sh ;;
  auto)
    if [ -n "${MIGRATE_DATABASE_URL:-}" ]; then
      if has_cli; then sh /app/scripts/migrate.sh; else echo "entrypoint: Prisma CLI yo'q — migratsiya o'tkazib yuborildi (migrate image'ini ishlating)" >&2; fi
    fi
    ;;
  *) ;;
esac
exec "$@"
