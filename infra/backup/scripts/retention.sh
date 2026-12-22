#!/usr/bin/env bash
# Saqlash siyosati: 14 kunlik + 8 haftalik + 12 oylik base backup.
# - Haftalik/oylik nusxalar WAL-G'da "permanent" deb belgilanadi (o'chirilmaydi).
# - Muddati o'tgan permanent nusxalar "impermanent" qilinadi.
# - Oxirgi 14 kunlikdan eskilari (permanent'lardan tashqari) `delete before` bilan o'chiriladi.
# PITR (istalgan daqiqaga qaytish) oynasi = 14 kun; haftalik/oylik nusxalar faqat o'sha nuqtaga tiklanadi.
# Foydalanish: retention.sh [--dry-run]
set -euo pipefail
SCRIPT_NAME=retention
# shellcheck source=common.sh
source "$(dirname "$0")/common.sh"

KEEP_DAILY="${KEEP_DAILY:-14}"
KEEP_WEEKLY="${KEEP_WEEKLY:-8}"
KEEP_MONTHLY="${KEEP_MONTHLY:-12}"
dry_run=false
[[ "${1:-}" == "--dry-run" ]] && dry_run=true

acquire_lock retention

list_json="$(wal-g backup-list --json --detail)"
if [[ -z "$list_json" || "$list_json" == "null" ]]; then
  log "backup'lar yo'q — o'tkazib yuborildi"
  exit 0
fi

# Har bir backup'ga epoch vaqt (ts) qo'shamiz va saqlanadiganlarni hisoblaymiz.
plan="$(jq -c \
  --argjson d "$KEEP_DAILY" --argjson w "$KEEP_WEEKLY" --argjson m "$KEEP_MONTHLY" '
  def epoch: sub("\\.[0-9]+"; "") | sub("(\\+00:00|Z)$"; "Z") | fromdateiso8601;
  def latest_per(fmt; n): group_by(.ts | strftime(fmt)) | map(max_by(.ts))
                          | sort_by(.ts) | reverse | .[:n];
  map(. + {ts: (.start_time | epoch)}) as $all
  | ($all | latest_per("%Y-%m-%d"; $d)) as $daily
  | (($all | latest_per("%G-%V"; $w)) + ($all | latest_per("%Y-%m"; $m)) | map(.backup_name) | unique) as $long
  | ($daily | map(.backup_name)) as $dailyNames
  | {
      oldest_daily: ($daily | min_by(.ts) | .backup_name),
      mark_permanent: [ $all[] | select((.backup_name | IN($long[])) and (.is_permanent | not)) | .backup_name ],
      mark_impermanent: [ $all[] | select(.is_permanent and ((.backup_name | IN($long[])) | not)
                                         and ((.backup_name | IN($dailyNames[])) | not)) | .backup_name ],
      keep: (($long + $dailyNames) | unique)
    }' <<<"$list_json")"

log "reja: $(jq -c '{oldest_daily, mark_permanent, mark_impermanent, keep_count: (.keep|length)}' <<<"$plan")"

if [[ "$dry_run" == "true" ]]; then
  exit 0
fi

while IFS= read -r name; do
  [[ -n "$name" ]] || continue
  log "permanent: $name"
  wal-g backup-mark "$name"
done < <(jq -r '.mark_permanent[]' <<<"$plan")

while IFS= read -r name; do
  [[ -n "$name" ]] || continue
  log "impermanent: $name"
  wal-g backup-mark -i "$name"
done < <(jq -r '.mark_impermanent[]' <<<"$plan")

oldest="$(jq -r '.oldest_daily // empty' <<<"$plan")"
if [[ -n "$oldest" ]]; then
  log "eski nusxalar o'chirilmoqda: ${oldest} dan oldingilar (permanent'lar qoladi)"
  wal-g delete before FIND_FULL "$oldest" --confirm
fi
log "tayyor"
