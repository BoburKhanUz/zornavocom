#!/usr/bin/env bash
# Mantiqiy dump'ni (logical-dump.sh) BO'SH bazaga tiklash.
#
# Foydalanish:
#   logical-restore.sh --identity AGE_KEY_FILE --dbname "postgresql://.../zornavo_restore" \
#                      [--object NAME|LATEST | --file LOCAL.dump.age] [--table NAME ...] [--jobs N]
#
# - Yopiq age kaliti serverda SAQLANMAYDI: tiklash vaqtida egasi vaqtincha beradi (tmpfs, keyin `shred -u`).
# - Maqsad baza bo'sh bo'lishi shart (jonli bazaga ustidan yozilmaydi); --table bilan faqat bitta jadval
#   (masalan, noto'g'ri o'chirilgan qatorlarni solishtirib qaytarish uchun alohida bazaga).
# - sha256 yig'indisi yuklangan .sha256 fayl bilan solishtiriladi.
set -euo pipefail
SCRIPT_NAME=logical-restore
# shellcheck source=common.sh
source "$(dirname "$0")/common.sh"

identity=""
dbname=""
object="LATEST"
file=""
jobs=4
tables=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --identity) identity="${2:?}"; shift ;;
    --dbname) dbname="${2:?}"; shift ;;
    --object) object="${2:?}"; shift ;;
    --file) file="${2:?}"; shift ;;
    --table) tables+=(--table "${2:?}"); shift ;;
    --jobs) jobs="${2:?}"; shift ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) die "noma'lum argument: $1" ;;
  esac
  shift
done
[[ -r "$identity" ]] || die "--identity (age yopiq kalit fayli) kerak"
[[ -n "$dbname" ]] || die "--dbname kerak"

work="$(mktemp -d "${SCRATCH_DIR}/lrestore-XXXXXX")"
trap 'rm -rf "$work"' EXIT

if [[ -z "$file" ]]; then
  setup_rclone_backup_remote
  remote_dir="r2backup:${BACKUP_R2_BUCKET:-zornavo-backups}/logical/${APP_ENV}"
  if [[ "$object" == "LATEST" ]]; then
    object="$(rclone lsf --s3-no-check-bucket --include '*.dump.age' "$remote_dir" | sort | tail -n 1)"
    [[ -n "$object" ]] || die "${remote_dir} da dump topilmadi"
  fi
  log "yuklab olinmoqda: ${remote_dir}/${object}"
  rclone copyto --s3-no-check-bucket "${remote_dir}/${object}" "${work}/${object}"
  if rclone cat --s3-no-check-bucket "${remote_dir}/${object}.sha256" >"${work}/${object}.sha256" 2>/dev/null; then
    (cd "$work" && sha256sum -c --quiet "${object}.sha256") || die "sha256 mos emas: ${object}"
    log "sha256 tekshirildi"
  else
    log "OGOHLANTIRISH: ${object}.sha256 topilmadi — yig'indi tekshirilmadi"
  fi
  file="${work}/${object}"
fi

# Maqsad baza bo'shligini tekshirish (public sxemada jadval bo'lmasligi kerak), --table rejimidan tashqari.
if (( ${#tables[@]} == 0 )); then
  n="$(psql -X -At -v ON_ERROR_STOP=1 --dbname="$dbname" \
    -c "select count(*) from pg_tables where schemaname = 'public'")"
  [[ "$n" == "0" ]] || die "maqsad bazada ${n} ta jadval bor — bo'sh baza bering (jonli bazaga tiklanmaydi)"
fi

# Shifrdan chiqarilgan dump faqat vaqtinchalik katalogda (pg_restore -j uchun fayl kerak), keyin o'chiriladi.
age -d -i "$identity" -o "${work}/plain.dump" "$file"
started="$(date +%s)"
pg_restore --exit-on-error --no-owner --no-privileges --jobs="$jobs" "${tables[@]}" \
  --dbname="$dbname" "${work}/plain.dump"
log "tiklandi: $(( $(date +%s) - started )) s"
