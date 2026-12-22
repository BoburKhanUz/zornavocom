#!/usr/bin/env bash
# Ikkinchi provayderga (AWS S3 / Backblaze B2) nusxa:
#   wal   — WAL-G prefiksi (R2 zornavo-backups/walg/<env>) -> secondary:<bucket>/walg/<env>
#           (ob'ektlar allaqachon libsodium bilan shifrlangan)
#   media — zornavo-originals (asl audio/video) va zornavo-backups/contracts (shartnoma PDF'lari)
#           -> rclone crypt bilan shifrlangan secondary:<bucket>/media-crypt
# Eslatma: `rclone copy` ishlatiladi (`sync` emas) — manbada o'chirilgan/buzilgan fayllar ikkinchi
# nusxani o'chirmaydi (ransomware himoyasi). Kalit faqat yozish (List + Put) huquqiga ega.
# HLS segmentlari (zornavo-media) nusxalanmaydi: asl fayldan qayta yaratiladi.
# Foydalanish: sync-secondary.sh wal|media|all
set -euo pipefail
SCRIPT_NAME=sync-secondary
# shellcheck source=common.sh
source "$(dirname "$0")/common.sh"

what="${1:-all}"
case "$what" in wal|media|all) ;; *) die "foydalanish: $0 wal|media|all" ;; esac

acquire_lock "sync-${what}"
setup_rclone_remotes

common_flags=(
  --size-only            # ob'ektlar o'zgarmas (UUID kalitlar); HEAD/GET huquqi kerak emas
  --s3-no-head
  --s3-no-check-bucket
  --transfers 8
  --checkers 16
  --retries 5
  --low-level-retries 10
  --stats-one-line
  --stats 5m
  --use-json-log
  --log-level NOTICE
)

record() {
  local kind="$1" status="$2"
  local now
  now="$(date +%s)"
  local prev_success
  prev_success="$(sed -n "s/^zornavo_backup_last_success_timestamp_seconds{type=\"${kind}\"} //p" \
    "${METRICS_DIR}/zornavo_backup_sync_${kind}.prom" 2>/dev/null || true)"
  local success_ts="${prev_success:-0}"
  [[ "$status" == "1" ]] && success_ts="$now"
  write_metrics "zornavo_backup_sync_${kind}" <<METRICS
# TYPE zornavo_backup_last_run_timestamp_seconds gauge
zornavo_backup_last_run_timestamp_seconds{type="${kind}"} ${now}
# TYPE zornavo_backup_last_run_success gauge
zornavo_backup_last_run_success{type="${kind}"} ${status}
# TYPE zornavo_backup_last_success_timestamp_seconds gauge
zornavo_backup_last_success_timestamp_seconds{type="${kind}"} ${success_ts}
METRICS
}

sync_wal() {
  local src="r2backup:${BACKUP_R2_BUCKET:-zornavo-backups}/walg/${APP_ENV}"
  local dst="secondary:${SECONDARY_S3_BUCKET:?}/walg/${APP_ENV}"
  log "WAL-G nusxasi: ${src} -> ${dst}"
  if rclone copy "${common_flags[@]}" "$src" "$dst"; then
    record sync_wal 1
  else
    record sync_wal 0
    notify "❌ WAL-G -> ikkinchi provayder nusxasi XATO"
    return 1
  fi
}

sync_media() {
  local dst rc=0
  dst="$(media_dest)"
  log "asl media nusxasi: r2media:zornavo-originals -> ${dst}originals"
  rclone copy "${common_flags[@]}" --exclude "hls/**" \
    "r2media:zornavo-originals" "${dst}originals" || rc=1
  log "shartnomalar nusxasi: r2backup:${BACKUP_R2_BUCKET:-zornavo-backups}/contracts -> ${dst}contracts"
  rclone copy "${common_flags[@]}" \
    "r2backup:${BACKUP_R2_BUCKET:-zornavo-backups}/contracts" "${dst}contracts" || rc=1
  if [[ "$rc" -eq 0 ]]; then
    record sync_media 1
  else
    record sync_media 0
    notify "❌ Media/shartnomalar -> ikkinchi provayder nusxasi XATO"
    return 1
  fi
}

case "$what" in
  wal) sync_wal ;;
  media) sync_media ;;
  all) sync_wal; sync_media ;;
esac
log "tayyor: ${what}"
