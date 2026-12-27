#!/usr/bin/env bash
# PostgreSQL archive_command: WAL segmentini WAL-G orqali R2'ga yuboradi.
# Nol bo'lmagan chiqish kodi = PostgreSQL segmentni o'chirmaydi va keyinroq qayta urinadi.
set -euo pipefail

if [[ "${WALG_ARCHIVE_DISABLED:-false}" == "true" ]]; then
  # Faqat lokal/sinov muhitlari uchun: arxivlash o'chirilgan (segment "arxivlangan" deb hisoblanadi).
  exit 0
fi

exec "${WALG_BIN:-/usr/local/bin/wal-g}" wal-push "$1"
