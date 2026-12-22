#!/usr/bin/env bash
# Backup & restore DRILL (to'liq, haqiqiy): ikki vaqtinchalik PostgreSQL 16 klasteri, haqiqiy backup skriptlari.
#
#   1. manba klaster (SRC_PORT): data checksums, archive_command = scripts/wal-push.sh (WAL-G -> S3)
#   2. sxema + ma'lumot (--schema-cmd, masalan migratsiyalar + seed) va sintetik yozuvlar (sql/drill-data.sql)
#   3. backup-now.sh (WAL-G base backup, libsodium)
#   4. yana yozuvlar -> restore point "drill_pitr" + barmoq izi F1 -> "xato" o'zgarishlar (DELETE/UPDATE) -> WAL arxiv
#   5. logical-dump.sh (pg_dump | age, throwaway kalit) -> S3, barmoq izi F2
#   6. restore.sh --target-name drill_pitr -> yangi klaster (DST_PORT) -> recovery/promote -> barmoq izi == F1
#   7. logical-restore.sh -> DST klasterda yangi baza -> barmoq izi == F2
#   8. sanity.sql (verify-restore bilan bir xil tekshiruvlar), vaqtlar va hajmlar hisoboti
#   9. verify-restore.sh (oylik cron skripti) shu ombordan to'liq ishlatiladi
#
# Production ma'lumotiga TEGMAYDI: hamma narsa DRILL_DIR ichida, alohida S3 prefiks (WALG_S3_PREFIX) talab qilinadi.
#
# Kerak: PostgreSQL 16 server binarlari (PG_BIN), wal-g, rclone, age, age-keygen, jq, flock.
# Muhit:
#   WALG_S3_PREFIX=s3://bucket/drill/<nom>  AWS_ACCESS_KEY_ID  AWS_SECRET_ACCESS_KEY  AWS_ENDPOINT  [AWS_REGION]
#   BACKUP_R2_BUCKET (logical dump bucket'i; standart = WALG_S3_PREFIX dagi bucket)
#   SRC_PORT=55501 DST_PORT=55502 DRILL_DIR=/var/tmp/zornavo-drill  DRILL_ROWS=20000 (play_events)
#   WALG_LIBSODIUM_KEY — bo'lmasa vaqtinchalik kalit yaratiladi
# Bayroqlar:
#   --schema-cmd "CMD"   DATABASE_URL (manba, superuser) bilan bajariladi (masalan: "sh apps/api/scripts/migrate.sh")
#   --keep               oxirida klasterlarni to'xtatmaydi/o'chirmaydi (qo'lda tekshirish uchun)
# Chiqish kodi 0 = hamma tekshiruv o'tdi. Hisobot: ${DRILL_DIR}/report.txt
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
schema_cmd=""
keep=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --schema-cmd) schema_cmd="${2:?}"; shift ;;
    --keep) keep=true ;;
    -h|--help) sed -n '2,27p' "$0"; exit 0 ;;
    *) echo "noma'lum argument: $1" >&2; exit 2 ;;
  esac
  shift
done

: "${WALG_S3_PREFIX:?WALG_S3_PREFIX kerak (alohida drill prefiksi!)}"
: "${AWS_ACCESS_KEY_ID:?}" "${AWS_SECRET_ACCESS_KEY:?}"
case "$WALG_S3_PREFIX" in
  */walg/production|*/walg/production/) echo "production WAL-G prefiksiga drill qilinmaydi" >&2; exit 2 ;;
esac
SRC_PORT="${SRC_PORT:-55501}"
DST_PORT="${DST_PORT:-55502}"
DRILL_DIR="${DRILL_DIR:-/var/tmp/zornavo-drill}"
DRILL_ROWS="${DRILL_ROWS:-20000}"
PG_BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/16/bin 2>/dev/null || dirname "$(command -v pg_ctl)")}"
bucket="${WALG_S3_PREFIX#s3://}"; bucket="${bucket%%/*}"
export BACKUP_R2_BUCKET="${BACKUP_R2_BUCKET:-$bucket}"
# APP_ENV majburan "drill": mantiqiy dump logical/drill/ ga tushadi (backup konteynerida APP_ENV=production bo'lsa ham
# production dump'lari va ularning retention'iga tegilmaydi).
export APP_ENV="${DRILL_APP_ENV:-drill}"
[[ "$APP_ENV" != "production" ]] || { echo "DRILL_APP_ENV=production taqiqlangan" >&2; exit 2; }
# Skriptlar ichidagi Telegram xabarlari (masalan verify-restore "✅ Oylik sinov") drill'da yuborilmaydi.
[[ "${DRILL_NOTIFY:-false}" == "true" ]] || unset TELEGRAM_ALERT_BOT_TOKEN TELEGRAM_ALERT_CHAT_ID
export AWS_REGION="${AWS_REGION:-us-east-1}" AWS_S3_FORCE_PATH_STYLE=true
export WALG_COMPRESSION_METHOD="${WALG_COMPRESSION_METHOD:-zstd}" WALG_DELTA_MAX_STEPS=0
export BACKUP_S3_PROVIDER="${BACKUP_S3_PROVIDER:-Other}"

for bin in wal-g rclone age age-keygen jq flock; do
  command -v "$bin" >/dev/null || { echo "kerak: $bin" >&2; exit 2; }
done
[[ -x "${PG_BIN}/pg_ctl" ]] || { echo "PG_BIN noto'g'ri: ${PG_BIN}" >&2; exit 2; }

if [[ -e "$DRILL_DIR" ]]; then
  echo "${DRILL_DIR} allaqachon mavjud — eski drill'ni o'chiring" >&2
  exit 2
fi
mkdir -p "$DRILL_DIR"
DRILL_DIR="$(cd "$DRILL_DIR" && pwd)"
src="${DRILL_DIR}/src"
dst="${DRILL_DIR}/dst"
run="${DRILL_DIR}/run"
report="${DRILL_DIR}/report.txt"

# Skriptlarni image'dagi kabi alohida katalogga nusxalaymiz (postgres foydalanuvchisi o'qiy oladi).
mkdir -p "${DRILL_DIR}/opt/scripts" "${DRILL_DIR}/opt/sql" "$run" "${DRILL_DIR}/scratch" "${DRILL_DIR}/metrics" "${DRILL_DIR}/keys"
cp "${here}/scripts/"*.sh "${DRILL_DIR}/opt/scripts/"
cp "${here}/sql/"*.sql "${DRILL_DIR}/opt/sql/"
chmod 0755 "${DRILL_DIR}/opt/scripts/"*.sh
export BACKUP_SCRIPTS_DIR="${DRILL_DIR}/opt/scripts" BACKUP_SQL_DIR="${DRILL_DIR}/opt/sql"
export METRICS_DIR="${DRILL_DIR}/metrics" SCRATCH_DIR="${DRILL_DIR}/scratch" LOCK_DIR="$run"
export WALG_BIN="${WALG_BIN:-$(command -v wal-g)}"

# Vaqtinchalik kalitlar: WAL-G libsodium (agar berilmagan bo'lsa) va age (FAQAT shu drill uchun).
umask 077
if [[ -z "${WALG_LIBSODIUM_KEY:-}" && -z "${WALG_LIBSODIUM_KEY_PATH:-}" ]]; then
  od -An -tx1 -N32 /dev/urandom | tr -d ' \n' >"${DRILL_DIR}/keys/libsodium.hex"
  export WALG_LIBSODIUM_KEY_PATH="${DRILL_DIR}/keys/libsodium.hex" WALG_LIBSODIUM_KEY_TRANSFORM=hex
fi
age-keygen -o "${DRILL_DIR}/keys/age.key" 2>/dev/null
BACKUP_AGE_RECIPIENTS="$(age-keygen -y "${DRILL_DIR}/keys/age.key")"
export BACKUP_AGE_RECIPIENTS
umask 022

if [[ "$(id -u)" == "0" ]]; then
  chown -R postgres:postgres "$DRILL_DIR"
  as_pg() { runuser -u postgres -m -- "$@"; }
else
  as_pg() { "$@"; }
fi

ts() { date +%s.%N; }
elapsed() { awk -v a="$1" -v b="$2" 'BEGIN { printf "%.1f", b - a }'; }
say() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*" | tee -a "$report" >&2; }
psql_at() { local port="$1"; shift; as_pg psql -X -v ON_ERROR_STOP=1 -h "$run" -p "$port" -U postgres -At "$@"; }

cleanup() {
  local code=$?
  if [[ "$keep" != "true" ]]; then
    as_pg "${PG_BIN}/pg_ctl" -D "$dst" -m immediate -w stop >/dev/null 2>&1 || true
    as_pg "${PG_BIN}/pg_ctl" -D "$src" -m immediate -w stop >/dev/null 2>&1 || true
    # Kalitlar va ma'lumotlarni o'chiramiz; hisobot va loglar saqlanadi.
    rm -rf "$src" "$dst" "${DRILL_DIR}/keys" "${DRILL_DIR}/scratch" "${DRILL_DIR}/opt"
  fi
  if (( code == 0 )); then say "DRILL: MUVAFFAQIYATLI"; else say "DRILL: XATO (kod ${code}) — loglar: ${DRILL_DIR}/*.log"; fi
}
trap cleanup EXIT

: >"$report"
say "drill boshlandi: dir=${DRILL_DIR} src=:${SRC_PORT} dst=:${DST_PORT} prefix=${WALG_S3_PREFIX}"

# ---------- 1. Manba klaster ----------
as_pg "${PG_BIN}/initdb" -D "$src" -U postgres -A trust --data-checksums -E UTF8 --locale=C.UTF-8 >"${DRILL_DIR}/initdb.log"
cat >>"${src}/postgresql.conf" <<CONF
# --- drill ---
listen_addresses = '127.0.0.1'
port = ${SRC_PORT}
unix_socket_directories = '${run}'
wal_level = replica
archive_mode = on
archive_command = '${BACKUP_SCRIPTS_DIR}/wal-push.sh %p'
archive_timeout = 60
max_wal_senders = 3
shared_preload_libraries = 'pg_stat_statements'
CONF
as_pg "${PG_BIN}/pg_ctl" -D "$src" -l "${DRILL_DIR}/src.log" -w start >/dev/null
psql_at "$SRC_PORT" -d postgres -c "CREATE DATABASE zornavo" >/dev/null
src_url="postgresql://postgres@127.0.0.1:${SRC_PORT}/zornavo?schema=public"

# ---------- 2. Sxema va ma'lumot ----------
if [[ -n "$schema_cmd" ]]; then
  t0="$(ts)"
  say "sxema: ${schema_cmd}"
  DATABASE_URL="$src_url" MIGRATE_DATABASE_URL="$src_url" bash -c "$schema_cmd" >"${DRILL_DIR}/schema.log" 2>&1 \
    || { tail -n 30 "${DRILL_DIR}/schema.log" >&2; exit 1; }
  say "sxema tayyor: $(elapsed "$t0" "$(ts)") s"
fi
psql_at "$SRC_PORT" -d zornavo -v phase=A -v rows="$DRILL_ROWS" -f "${BACKUP_SQL_DIR}/drill-data.sql" | tee -a "$report" >&2

# ---------- 3. Base backup ----------
pg_env=(env PGHOST="$run" PGPORT="$SRC_PORT" PGUSER=postgres PGDATABASE=zornavo PGDATA="$src")
t0="$(ts)"
as_pg "${pg_env[@]}" "${BACKUP_SCRIPTS_DIR}/backup-now.sh" --no-retention >"${DRILL_DIR}/backup.log" 2>&1
t_base="$(elapsed "$t0" "$(ts)")"
base_json="$(as_pg wal-g backup-list --json --detail 2>/dev/null | jq -c 'max_by(.start_time)')"
say "base backup: ${t_base} s, nom=$(jq -r .backup_name <<<"$base_json"), hajm: asl=$(jq -r .uncompressed_size <<<"$base_json") B, siqilgan+shifrlangan=$(jq -r .compressed_size <<<"$base_json") B"
grep -q 'zornavo_backup_last_run_success{type="base"} 1' "${METRICS_DIR}/zornavo_backup_base.prom" \
  || { echo "base backup metrikasi yozilmadi" >&2; exit 1; }
# Retention rejasi (jq hisob-kitobi) haqiqiy backup-list bilan — o'chirmasdan (--dry-run)
as_pg "${BACKUP_SCRIPTS_DIR}/retention.sh" --dry-run >>"${DRILL_DIR}/backup.log" 2>&1 \
  || { echo "retention.sh --dry-run xato" >&2; tail -n 5 "${DRILL_DIR}/backup.log" >&2; exit 1; }
say "retention reja: $(sed -n 's/.*reja: //p' "${DRILL_DIR}/backup.log" | tail -n 1)"

# ---------- 4. Base backup'dan keyingi yozuvlar + PITR nuqtasi ----------
psql_at "$SRC_PORT" -d zornavo -v phase=B -v rows="$DRILL_ROWS" -f "${BACKUP_SQL_DIR}/drill-data.sql" | tee -a "$report" >&2
psql_at "$SRC_PORT" -d zornavo -f "${BACKUP_SQL_DIR}/fingerprint.sql" >"${DRILL_DIR}/fp_pitr_expected.txt"
psql_at "$SRC_PORT" -d zornavo -c "SELECT pg_create_restore_point('drill_pitr')" >/dev/null
pitr_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
# "Xato" o'zgarishlar (PITR ularni qaytarmasligi kerak)
psql_at "$SRC_PORT" -d zornavo -v phase=C -v rows="$DRILL_ROWS" -f "${BACKUP_SQL_DIR}/drill-data.sql" | tee -a "$report" >&2
psql_at "$SRC_PORT" -d zornavo -f "${BACKUP_SQL_DIR}/fingerprint.sql" >"${DRILL_DIR}/fp_final.txt"

# WAL arxivlanishini kutish (RPO o'lchovi: switch -> arxivda)
t0="$(ts)"
last_wal="$(psql_at "$SRC_PORT" -d zornavo -c "SELECT pg_walfile_name(pg_switch_wal())")"
until [[ "$(psql_at "$SRC_PORT" -d zornavo -c "SELECT coalesce(last_archived_wal, '') >= '${last_wal}' FROM pg_stat_archiver")" == "t" ]]; do
  (( $(date +%s) - ${t0%.*} < 120 )) || { echo "WAL ${last_wal} 120 s ichida arxivlanmadi" >&2; exit 1; }
  sleep 0.5
done
failed_count="$(psql_at "$SRC_PORT" -d zornavo -c "SELECT failed_count FROM pg_stat_archiver")"
say "WAL arxiv: ${last_wal} $(elapsed "$t0" "$(ts)") s ichida arxivlandi, archiver xatolari=${failed_count}"

# ---------- 5. Mantiqiy dump (age) ----------
t0="$(ts)"
logical_obj="$(as_pg "${pg_env[@]}" "${BACKUP_SCRIPTS_DIR}/logical-dump.sh" 2>"${DRILL_DIR}/logical-dump.log" | tail -n 1)"
say "logical dump (pg_dump|age): $(elapsed "$t0" "$(ts)") s -> ${logical_obj##*/}, $(sed -n 's/^zornavo_backup_logical_size_bytes //p' "${METRICS_DIR}/zornavo_backup_logical.prom") B"

# ---------- 6. PITR restore -> yangi klaster ----------
t0="$(ts)"
as_pg env PGDATA="$dst" "${BACKUP_SCRIPTS_DIR}/restore.sh" --dest "$dst" --target-name drill_pitr 2>"${DRILL_DIR}/restore.log"
t_fetch="$(elapsed "$t0" "$(ts)")"
# Manba konfiguratsiyasi base backup bilan keladi: port/archive'ni almashtiramiz (ikki klaster bir S3 prefiksga yozmasin).
cat >>"${dst}/postgresql.conf" <<CONF
# --- drill restore ---
port = ${DST_PORT}
archive_mode = off
CONF
as_pg env PGDATA="$dst" "${PG_BIN}/pg_ctl" -D "$dst" -l "${DRILL_DIR}/dst.log" -w -t 600 start >/dev/null
until [[ "$(psql_at "$DST_PORT" -d postgres -c 'SELECT pg_is_in_recovery()' 2>/dev/null)" == "f" ]]; do
  (( $(date +%s) - ${t0%.*} < 900 )) || { echo "recovery 15 daqiqada tugamadi" >&2; exit 1; }
  sleep 0.5
done
t_restore="$(elapsed "$t0" "$(ts)")"
grep -q 'recovery stopping at restore point "drill_pitr"' "${DRILL_DIR}/dst.log" \
  || { echo "dst.log: restore point'da to'xtamadi" >&2; tail -n 20 "${DRILL_DIR}/dst.log" >&2; exit 1; }
psql_at "$DST_PORT" -d zornavo -f "${BACKUP_SQL_DIR}/fingerprint.sql" >"${DRILL_DIR}/fp_pitr_restored.txt"
say "PITR restore: backup-fetch ${t_fetch} s, jami (fetch + WAL replay + promote) ${t_restore} s; timeline=$(psql_at "$DST_PORT" -d postgres -c 'SELECT timeline_id FROM pg_control_checkpoint()')"

compare() {
  local name="$1" expected="$2" actual="$3"
  local tables rows
  tables="$(wc -l <"$expected")"
  rows="$(awk -F'|' '$2 != "partitioned" { s += $3 } END { print s + 0 }' "$expected")"
  if diff -u "$expected" "$actual" >"${DRILL_DIR}/diff_${name}.txt"; then
    say "OK ${name}: ${tables} jadval/partitsiya, ${rows} qator — soni va md5 bir xil"
  else
    say "FAIL ${name}: farq bor (${DRILL_DIR}/diff_${name}.txt)"
    head -n 20 "${DRILL_DIR}/diff_${name}.txt" >&2
    return 1
  fi
}
compare pitr "${DRILL_DIR}/fp_pitr_expected.txt" "${DRILL_DIR}/fp_pitr_restored.txt"
if diff -q "${DRILL_DIR}/fp_pitr_expected.txt" "${DRILL_DIR}/fp_final.txt" >/dev/null; then
  say "FAIL: C fazasi o'zgarishlari ko'rinmadi — PITR sinovi ma'nosiz"; exit 1
else
  say "OK: restore point'dan keyingi o'zgarishlar (C fazasi) tiklangan bazada YO'Q"
fi
psql_at "$DST_PORT" -d zornavo -f "${BACKUP_SQL_DIR}/drill-data.sql" -v phase=report -v rows=0 | sed 's/^/  pitr /' | tee -a "$report" >&2

# ---------- 7. Logical restore -> yangi baza ----------
psql_at "$DST_PORT" -d postgres -c "CREATE DATABASE zornavo_logical" >/dev/null
t0="$(ts)"
as_pg env PGHOST="$run" PGPORT="$DST_PORT" PGUSER=postgres "${BACKUP_SCRIPTS_DIR}/logical-restore.sh" \
  --identity "${DRILL_DIR}/keys/age.key" --object "${logical_obj##*/}" \
  --dbname "postgresql://postgres@127.0.0.1:${DST_PORT}/zornavo_logical" 2>"${DRILL_DIR}/logical-restore.log"
say "logical restore: $(elapsed "$t0" "$(ts)") s"
psql_at "$DST_PORT" -d zornavo_logical -f "${BACKUP_SQL_DIR}/fingerprint.sql" >"${DRILL_DIR}/fp_logical_restored.txt"
compare logical "${DRILL_DIR}/fp_final.txt" "${DRILL_DIR}/fp_logical_restored.txt"

# Noto'g'ri kalit bilan shifrdan chiqarib bo'lmasligi (shifrlash haqiqatan ishlayotgani)
as_pg age-keygen -o "${DRILL_DIR}/keys/wrong.key" 2>/dev/null
if as_pg env PGHOST="$run" PGPORT="$DST_PORT" PGUSER=postgres "${BACKUP_SCRIPTS_DIR}/logical-restore.sh" \
     --identity "${DRILL_DIR}/keys/wrong.key" --object "${logical_obj##*/}" \
     --dbname "postgresql://postgres@127.0.0.1:${DST_PORT}/postgres" --table none >/dev/null 2>&1; then
  say "FAIL: boshqa age kaliti bilan ham ochildi"; exit 1
fi
say "OK: boshqa age kaliti bilan dump ochilmaydi"

# ---------- 8. Sanity (verify-restore.sh bilan bir xil) ----------
sanity="$(psql_at "$DST_PORT" -d zornavo -f "${BACKUP_SQL_DIR}/sanity.sql")"
printf '%s\n' "$sanity" | sed 's/^/  sanity /' | tee -a "$report" >&2
if grep -q '^FAIL' <<<"$sanity"; then exit 1; fi

# ---------- 9. Oylik avtomatik sinov skriptining o'zi (verify-restore.sh, LATEST, oxirigacha replay) ----------
t0="$(ts)"
if as_pg env PGDATA="$src" "${BACKUP_SCRIPTS_DIR}/verify-restore.sh" primary >"${DRILL_DIR}/verify-restore.log" 2>&1; then
  say "OK verify-restore.sh primary: $(elapsed "$t0" "$(ts)") s, $(grep -o 'zornavo_backup_verify_data_lag_seconds{[^}]*} [0-9]*' "${METRICS_DIR}/zornavo_backup_verify.prom")"
else
  say "FAIL verify-restore.sh (${DRILL_DIR}/verify-restore.log)"; tail -n 20 "${DRILL_DIR}/verify-restore.log" >&2; exit 1
fi

say "xulosa: base=${t_base}s, pitr_restore=${t_restore}s, pitr_target=drill_pitr (${pitr_at})"
