#!/usr/bin/env bash
# Mantiqiy (pg_dump) nusxa: WAL-G fizik nusxalariga MUSTAQIL ikkinchi himoya qatlami.
#   pg_dump -Fc  ->  age (faqat PUBLIC kalit(lar) bilan shifrlash)  ->  R2 zornavo-backups/logical/<env>/
# Nega: WAL-G nusxasi libsodium kaliti va bir xil PG major versiyasiga bog'liq; mantiqiy dump esa
#   - boshqa PG versiyasiga / boshqa serverga tiklanadi, bitta jadvalni alohida tiklash mumkin;
#   - age bilan shifrlangan: serverda faqat public kalit — server buzilsa ham eski dump'larni o'qib bo'lmaydi
#     (yopiq kalit faqat egasida offline, SECURITY.md -> "Kalitlar").
# Foydalanish: logical-dump.sh [--keep-days N] [--no-upload --out FILE]
#   BACKUP_AGE_RECIPIENTS — "age1..." public kalitlar (bo'sh joy yoki vergul bilan), kamida bittasi SHART.
set -euo pipefail
SCRIPT_NAME=logical-dump
# shellcheck source=common.sh
source "$(dirname "$0")/common.sh"

keep_days="${LOGICAL_KEEP_DAYS:-56}"
upload=true
out=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --keep-days) keep_days="${2:?}"; shift ;;
    --no-upload) upload=false ;;
    --out) out="${2:?}"; shift ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) die "noma'lum argument: $1" ;;
  esac
  shift
done

acquire_lock logical-dump
load_pg_password
: "${PGDATABASE:=zornavo}"

recipients=()
for r in ${BACKUP_AGE_RECIPIENTS//,/ }; do
  [[ "$r" == age1* ]] || die "BACKUP_AGE_RECIPIENTS da noto'g'ri kalit: ${r:0:12}..."
  recipients+=(-r "$r")
done
(( ${#recipients[@]} > 0 )) || die "BACKUP_AGE_RECIPIENTS bo'sh — kamida bitta age public kalit kerak"

remote_dir="r2backup:${BACKUP_R2_BUCKET:-zornavo-backups}/logical/${APP_ENV}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="zornavo-${APP_ENV}-${stamp}.dump.age"
started="$(date +%s)"

LAST_SUCCESS="$(sed -n 's/^zornavo_backup_last_success_timestamp_seconds{type="logical"} //p' \
  "${METRICS_DIR}/zornavo_backup_logical.prom" 2>/dev/null || true)"
on_error() {
  local code=$?
  write_metrics zornavo_backup_logical <<METRICS
# TYPE zornavo_backup_last_run_timestamp_seconds gauge
zornavo_backup_last_run_timestamp_seconds{type="logical"} $(date +%s)
# TYPE zornavo_backup_last_run_success gauge
zornavo_backup_last_run_success{type="logical"} 0
# TYPE zornavo_backup_last_success_timestamp_seconds gauge
zornavo_backup_last_success_timestamp_seconds{type="logical"} ${LAST_SUCCESS:-0}
METRICS
  notify "❌ Mantiqiy dump (pg_dump + age) XATO (kod ${code})"
  exit "$code"
}
trap on_error ERR

work="$(mktemp -d "${SCRATCH_DIR}/logical-XXXXXX")"
trap 'rm -rf "$work"' EXIT
file="${out:-${work}/${name}}"

log "pg_dump boshlandi: ${PGDATABASE} -> ${name}"
# Shifrlanmagan dump diskka yozilmaydi: pg_dump | age to'g'ridan-to'g'ri shifrlangan faylga.
# pipefail: pg_dump xatosi ham butun pipeline'ni xato qiladi.
pg_dump --format=custom --compress=6 --no-owner --no-privileges --lock-wait-timeout=120s \
  --dbname="$PGDATABASE" | age "${recipients[@]}" -o "$file"
size="$(stat -c %s "$file")"
sha="$(sha256sum "$file" | cut -d' ' -f1)"
log "dump tayyor: ${size} bayt, sha256=${sha}"

if [[ "$upload" == "true" ]]; then
  setup_rclone_backup_remote
  rclone copyto --s3-no-check-bucket --retries 5 "$file" "${remote_dir}/${name}"
  printf '%s  %s\n' "$sha" "$name" | rclone rcat --s3-no-check-bucket "${remote_dir}/${name}.sha256"
  # Yuklangan ob'ekt hajmi lokal fayl bilan bir xilligini tekshiramiz.
  remote_size="$(rclone lsjson --s3-no-check-bucket "${remote_dir}/${name}" | jq '.[0].Size')"
  [[ "$remote_size" == "$size" ]] || die "yuklangan hajm mos emas: ${remote_size} != ${size}"
  if (( keep_days > 0 )); then
    log "saqlash: ${keep_days} kundan eski mantiqiy dump'lar o'chiriladi"
    rclone delete --s3-no-check-bucket --min-age "${keep_days}d" "$remote_dir" || log "eski dump'larni o'chirishda xato (davom etiladi)"
  fi
fi

finished="$(date +%s)"
write_metrics zornavo_backup_logical <<METRICS
# TYPE zornavo_backup_last_run_timestamp_seconds gauge
zornavo_backup_last_run_timestamp_seconds{type="logical"} ${finished}
# TYPE zornavo_backup_last_run_success gauge
zornavo_backup_last_run_success{type="logical"} 1
# TYPE zornavo_backup_last_success_timestamp_seconds gauge
zornavo_backup_last_success_timestamp_seconds{type="logical"} ${finished}
# TYPE zornavo_backup_duration_seconds gauge
zornavo_backup_duration_seconds{type="logical"} $((finished - started))
# HELP zornavo_backup_logical_size_bytes Oxirgi mantiqiy dump hajmi (shifrlangan).
# TYPE zornavo_backup_logical_size_bytes gauge
zornavo_backup_logical_size_bytes ${size}
METRICS
printf '%s\n' "${remote_dir}/${name}"
log "tayyor ($((finished - started)) s)"
