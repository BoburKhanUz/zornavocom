#!/usr/bin/env bash
# PostgreSQL restore_command: WAL segmentini WAL-G orqali oladi.
# Manba PGDATA ichidagi `zornavo_restore_source` faylidan (restore.sh yozadi): primary | secondary.
set -euo pipefail

# PostgreSQL restore_command'ni PGDATA ichida (cwd) ishga tushiradi — avval shu katalogga qaraymiz:
# backup konteyneridagi PGDATA env jonli bazaga ishora qilishi mumkin (verify-restore boshqa katalogda tiklaydi).
source_file="${PWD}/zornavo_restore_source"
[[ -f "$source_file" ]] || source_file="${PGDATA:-/var/lib/postgresql/data/pgdata}/zornavo_restore_source"
if [[ -f "$source_file" && "$(cat "$source_file")" == "secondary" ]]; then
  # shellcheck source=common.sh
  source "$(dirname "$0")/common.sh"
  use_walg_source secondary
fi

exec "${WALG_BIN:-/usr/local/bin/wal-g}" wal-fetch "$1" "$2"
