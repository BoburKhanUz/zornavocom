#!/usr/bin/env bash
# Point-in-time restore: WAL-G base backup + WAL replay -> bo'sh PGDATA katalogiga.
#
# Foydalanish:
#   restore.sh --dest DIR [--backup NAME|LATEST] [--target-time "YYYY-MM-DD HH:MM:SS+05"]
#              [--target-name RESTORE_POINT] [--source primary|secondary] [--force]
#
# Natija: DIR ichida tiklashga tayyor PGDATA (recovery.signal + recovery sozlamalari).
# PostgreSQL shu katalog bilan ishga tushirilganda WAL'larni o'qiydi, maqsadga yetgach
# `promote` qiladi va oddiy ishga o'tadi. To'liq tartib: infra/README.md -> "Tiklash (restore)".
set -euo pipefail
SCRIPT_NAME=restore
# shellcheck source=common.sh
source "$(dirname "$0")/common.sh"

dest=""
backup="LATEST"
target_time=""
target_name=""
source_name="primary"
force=false

usage() { sed -n '2,12p' "$0"; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dest) dest="${2:?}"; shift ;;
    --backup) backup="${2:?}"; shift ;;
    --target-time) target_time="${2:?}"; shift ;;
    --target-name) target_name="${2:?}"; shift ;;
    --source) source_name="${2:?}"; shift ;;
    --force) force=true ;;
    -h|--help) usage; exit 0 ;;
    *) usage; die "noma'lum argument: $1" ;;
  esac
  shift
done

[[ -n "$dest" ]] || { usage; die "--dest kerak"; }
if [[ -n "$target_time" && -n "$target_name" ]]; then
  die "--target-time va --target-name birga berilmaydi"
fi

if [[ -d "$dest" ]] && [[ -n "$(ls -A "$dest" 2>/dev/null)" ]]; then
  if [[ "$force" != "true" ]]; then
    die "${dest} bo'sh emas. Ishlayotgan bazani ustidan yozmaslik uchun to'xtatildi (--force faqat ongli ravishda)."
  fi
  log "OGOHLANTIRISH: ${dest} tozalanmoqda (--force)"
  find "$dest" -mindepth 1 -delete
fi
mkdir -p "$dest"
chmod 0700 "$dest"

use_walg_source "$source_name"
log "manba: ${source_name} (${WALG_S3_PREFIX}), backup: ${backup}"

wal-g backup-fetch "$dest" "$backup"

# Tiklash sozlamalari (postgresql.auto.conf asosiy konfiguratsiyadan ustun turadi)
printf '%s\n' "$source_name" >"${dest}/zornavo_restore_source"
touch "${dest}/recovery.signal"
{
  echo ""
  echo "# --- zornavo restore.sh ($(date -u +%Y-%m-%dT%H:%M:%SZ)) ---"
  # Skript yo'li image'da /opt/zornavo-backup/scripts; drill'da repo yo'li (common.sh -> BACKUP_SCRIPTS_DIR).
  echo "restore_command = '${BACKUP_SCRIPTS_DIR}/wal-fetch.sh %f %p'"
  echo "recovery_target_timeline = 'latest'"
  if [[ -n "$target_time" ]]; then
    echo "recovery_target_time = '${target_time}'"
    echo "recovery_target_inclusive = true"
  elif [[ -n "$target_name" ]]; then
    echo "recovery_target_name = '${target_name}'"
  fi
  echo "recovery_target_action = 'promote'"
} >>"${dest}/postgresql.auto.conf"

log "tayyor. Keyingi qadam: PostgreSQL'ni PGDATA=${dest} bilan ishga tushiring (README -> Tiklash)."
log "Tiklash tugagach postgresql.auto.conf'dagi 'zornavo restore.sh' blokini olib tashlang."
