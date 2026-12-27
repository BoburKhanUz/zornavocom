#!/usr/bin/env bash
# To'liq (base) backup: WAL-G -> R2, keyin saqlash siyosati (retention).
# Cron har kecha ishga tushiradi; qo'lda ham chaqirish mumkin:
#   docker compose exec backup backup-now.sh [--no-retention] [--permanent]
set -euo pipefail
SCRIPT_NAME=backup-now
# shellcheck source=common.sh
source "$(dirname "$0")/common.sh"

run_retention=true
push_args=(--full)
while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-retention) run_retention=false ;;
    --permanent) push_args+=(--permanent) ;;
    -h|--help)
      sed -n '2,5p' "$0"
      exit 0
      ;;
    *) die "noma'lum argument: $1" ;;
  esac
  shift
done

acquire_lock basebackup
load_pg_password
: "${PGDATA:?PGDATA kerak}"

started="$(date +%s)"
on_error() {
  local code=$?
  write_metrics zornavo_backup_base <<METRICS
# HELP zornavo_backup_last_run_timestamp_seconds Oxirgi urinish vaqti.
# TYPE zornavo_backup_last_run_timestamp_seconds gauge
zornavo_backup_last_run_timestamp_seconds{type="base"} $(date +%s)
# HELP zornavo_backup_last_run_success 1 = oxirgi urinish muvaffaqiyatli.
# TYPE zornavo_backup_last_run_success gauge
zornavo_backup_last_run_success{type="base"} 0
zornavo_backup_last_success_timestamp_seconds{type="base"} ${LAST_SUCCESS:-0}
METRICS
  notify "❌ Base backup XATO (kod ${code}). Loglarni tekshiring: docker compose logs backup"
  exit "$code"
}
LAST_SUCCESS="$(sed -n 's/^zornavo_backup_last_success_timestamp_seconds{type="base"} //p' \
  "${METRICS_DIR}/zornavo_backup_base.prom" 2>/dev/null || true)"
trap on_error ERR

log "base backup boshlandi (${WALG_S3_PREFIX})"
wal-g backup-push "${push_args[@]}" "$PGDATA"
finished="$(date +%s)"
log "base backup tugadi: $((finished - started)) s"

if [[ "$run_retention" == "true" ]]; then
  "$(dirname "$0")/retention.sh"
fi

backup_count="$(wal-g backup-list --json 2>/dev/null | jq 'length' || echo 0)"
write_metrics zornavo_backup_base <<METRICS
# HELP zornavo_backup_last_run_timestamp_seconds Oxirgi urinish vaqti.
# TYPE zornavo_backup_last_run_timestamp_seconds gauge
zornavo_backup_last_run_timestamp_seconds{type="base"} ${finished}
# HELP zornavo_backup_last_run_success 1 = oxirgi urinish muvaffaqiyatli.
# TYPE zornavo_backup_last_run_success gauge
zornavo_backup_last_run_success{type="base"} 1
# HELP zornavo_backup_last_success_timestamp_seconds Oxirgi muvaffaqiyatli backup vaqti.
# TYPE zornavo_backup_last_success_timestamp_seconds gauge
zornavo_backup_last_success_timestamp_seconds{type="base"} ${finished}
# HELP zornavo_backup_duration_seconds Oxirgi backup davomiyligi.
# TYPE zornavo_backup_duration_seconds gauge
zornavo_backup_duration_seconds{type="base"} $((finished - started))
# HELP zornavo_backup_count Ombordagi base backup'lar soni.
# TYPE zornavo_backup_count gauge
zornavo_backup_count{storage="primary"} ${backup_count}
METRICS
log "tayyor"
