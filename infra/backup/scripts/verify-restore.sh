#!/usr/bin/env bash
# Oylik avtomatik tiklash sinovi: oxirgi backup'ni vaqtinchalik katalogga tiklaydi, shu konteyner
# ichida alohida (tarmoqsiz, unix socket) PostgreSQL ishga tushiradi, sanity SQL'ni bajaradi,
# natijani Telegram'ga va Prometheus metrikasiga yozadi, so'ng hammasini o'chiradi.
# Docker socket kerak emas — zornavo-pg image'da PostgreSQL server binarlari bor.
# Foydalanish: verify-restore.sh [primary|secondary]   (standart: toq oy = primary, juft = secondary)
set -euo pipefail
SCRIPT_NAME=verify-restore
# shellcheck source=common.sh
source "$(dirname "$0")/common.sh"

month="$(date +%-m)"
default_source=primary
(( month % 2 == 0 )) && default_source=secondary
source_name="${1:-$default_source}"

acquire_lock verify-restore
PG_BIN="$(dirname "$(command -v pg_ctl 2>/dev/null || echo /usr/lib/postgresql/16/bin/pg_ctl)")"
[[ -x "${PG_BIN}/pg_ctl" ]] || PG_BIN=/usr/lib/postgresql/16/bin

work="$(mktemp -d "${SCRATCH_DIR}/verify-XXXXXX")"
data="${work}/data"
run="${work}/run"
mkdir -p "$run"
chmod 0700 "$work" "$run"
started="$(date +%s)"
pg_started=false

cleanup() {
  if [[ "$pg_started" == "true" ]]; then
    "${PG_BIN}/pg_ctl" -D "$data" -m immediate -w stop >/dev/null 2>&1 || true
  fi
  # wal-g prefetch jarayonlari bir lahza yozishda davom etishi mumkin — qayta urinish.
  rm -rf "$work" 2>/dev/null || { sleep 3; rm -rf "$work"; }
}
trap cleanup EXIT

fail() {
  local msg="$1"
  local now
  now="$(date +%s)"
  write_metrics zornavo_backup_verify <<METRICS
# TYPE zornavo_backup_last_run_timestamp_seconds gauge
zornavo_backup_last_run_timestamp_seconds{type="verify"} ${now}
# TYPE zornavo_backup_last_run_success gauge
zornavo_backup_last_run_success{type="verify"} 0
# TYPE zornavo_backup_last_success_timestamp_seconds gauge
zornavo_backup_last_success_timestamp_seconds{type="verify"} ${LAST_SUCCESS:-0}
METRICS
  if [[ -f "${work}/postgres.log" ]]; then
    log "postgres log (oxiri):"
    tail -n 40 "${work}/postgres.log" >&2 || true
  fi
  notify "❌ Oylik tiklash sinovi MUVAFFAQIYATSIZ (manba: ${source_name}): ${msg}"
  exit 1
}
LAST_SUCCESS="$(sed -n 's/^zornavo_backup_last_success_timestamp_seconds{type="verify"} //p' \
  "${METRICS_DIR}/zornavo_backup_verify.prom" 2>/dev/null || true)"
trap 'fail "kutilmagan xato (qator ${LINENO})"' ERR

log "tiklash sinovi boshlandi: manba=${source_name}, katalog=${work}"
"$(dirname "$0")/restore.sh" --dest "$data" --source "$source_name"

cat >"${work}/pg_hba.conf" <<'HBA'
local all all peer
HBA

# hot_standby=off: recovery paytida ulanish yo'q, shuning uchun primary'dagi max_connections/max_wal_senders va
# h.k.dan kichik qiymatlar bilan ham tiklash ishlaydi ("recovery aborted because of insufficient parameter settings"
# xatosi faqat hot_standby=on'da tekshiriladi). pg_ctl -w promote'dan keyin ulanish ochilganda qaytadi.
export PGDATA="$data"
"${PG_BIN}/pg_ctl" -D "$data" -l "${work}/postgres.log" -w -t 3600 start -o "\
 -c config_file=${data}/postgresql.conf \
 -c hba_file=${work}/pg_hba.conf \
 -c listen_addresses='' \
 -c port=55432 \
 -c unix_socket_directories=${run} \
 -c archive_mode=off \
 -c shared_buffers=512MB \
 -c hot_standby=off \
 -c max_connections=20 \
 -c max_wal_senders=0 \
 -c wal_level=replica \
 -c shared_preload_libraries=pg_stat_statements" \
  || fail "PostgreSQL ishga tushmadi"
pg_started=true

psql_v() { psql -X -v ON_ERROR_STOP=1 -h "$run" -p 55432 -U postgres -d zornavo -At "$@"; }

# Recovery tugashini kutish (promote)
deadline=$(( $(date +%s) + 7200 ))
until [[ "$(psql_v -c 'select pg_is_in_recovery()')" == "f" ]]; do
  (( $(date +%s) < deadline )) || fail "recovery 2 soatda tugamadi"
  sleep 5
done

replay_ts="$(psql_v -c "select coalesce(extract(epoch from pg_last_xact_replay_timestamp())::bigint, 0)")"
report="$(psql_v -f "${BACKUP_SQL_DIR}/sanity.sql")" || fail "sanity SQL xato"
log "sanity natijasi:"
printf '%s\n' "$report" >&2

if grep -q '^FAIL' <<<"$report"; then
  fail "$(grep '^FAIL' <<<"$report" | head -5 | tr '\n' ' ')"
fi

finished="$(date +%s)"
lag=0
(( replay_ts > 0 )) && lag=$(( started - replay_ts ))
write_metrics zornavo_backup_verify <<METRICS
# TYPE zornavo_backup_last_run_timestamp_seconds gauge
zornavo_backup_last_run_timestamp_seconds{type="verify"} ${finished}
# TYPE zornavo_backup_last_run_success gauge
zornavo_backup_last_run_success{type="verify"} 1
# TYPE zornavo_backup_last_success_timestamp_seconds gauge
zornavo_backup_last_success_timestamp_seconds{type="verify"} ${finished}
# HELP zornavo_backup_verify_duration_seconds Tiklash sinovi davomiyligi.
# TYPE zornavo_backup_verify_duration_seconds gauge
zornavo_backup_verify_duration_seconds{source="${source_name}"} $((finished - started))
# HELP zornavo_backup_verify_data_lag_seconds Tiklangan ma'lumotning sinov boshlanishiga nisbatan eskiligi.
# TYPE zornavo_backup_verify_data_lag_seconds gauge
zornavo_backup_verify_data_lag_seconds{source="${source_name}"} ${lag}
METRICS

summary="$(grep -E '^(OK|INFO)' <<<"$report" | head -12)"
notify "✅ Oylik tiklash sinovi muvaffaqiyatli (manba: ${source_name}, $(( (finished - started) / 60 )) daq, ma'lumot eskiligi ${lag} s)
${summary}"
log "tayyor"
