#!/usr/bin/env bash
# Backup skriptlari uchun umumiy funksiyalar. `source` qilinadi, to'g'ridan-to'g'ri ishga tushirilmaydi.
# shellcheck disable=SC2034

set -euo pipefail

APP_ENV="${APP_ENV:-production}"
METRICS_DIR="${METRICS_DIR:-/metrics}"
SCRATCH_DIR="${SCRATCH_DIR:-/scratch}"
LOCK_DIR="${LOCK_DIR:-/tmp}"

log() {
  printf '%s [%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${SCRIPT_NAME:-backup}" "$*" >&2
}

die() {
  log "XATO: $*"
  exit 1
}

# Telegram'ga xabar (token/chat bo'lmasa jim o'tkazib yuboriladi). Xato backup'ni to'xtatmaydi.
notify() {
  local text="$1"
  if [[ -z "${TELEGRAM_ALERT_BOT_TOKEN:-}" || -z "${TELEGRAM_ALERT_CHAT_ID:-}" ]]; then
    log "telegram sozlanmagan, xabar: ${text}"
    return 0
  fi
  curl -fsS --max-time 20 -o /dev/null \
    "https://api.telegram.org/bot${TELEGRAM_ALERT_BOT_TOKEN}/sendMessage" \
    --data-urlencode "chat_id=${TELEGRAM_ALERT_CHAT_ID}" \
    --data-urlencode "text=[zornavo/${APP_ENV}] ${text}" \
    --data-urlencode "disable_web_page_preview=true" \
    || log "telegram xabari yuborilmadi"
}

# Prometheus textfile collector uchun metrika fayli (node-exporter o'qiydi).
# write_metrics <fayl-nomi> <<'EOF' ... EOF   — stdin'dagi qatorlar atomar yoziladi.
write_metrics() {
  local name="$1" tmp
  [[ -d "$METRICS_DIR" ]] || return 0
  # Metrika yozilmasa ham zaxiraning o'zi muvaffaqiyatli hisoblanadi — skript yiqilmaydi, logda qoladi.
  if ! tmp="$(mktemp "${METRICS_DIR}/.${name}.XXXXXX")"; then
    log "OGOHLANTIRISH: metrika yozilmadi (${METRICS_DIR} ruxsatlari)"
    return 0
  fi
  cat >"$tmp"
  chmod 0644 "$tmp"
  mv -f "$tmp" "${METRICS_DIR}/${name}.prom"
}

# Bir vaqtning o'zida bitta nusxa ishlashi uchun qulf.
acquire_lock() {
  local name="$1"
  exec 9>"${LOCK_DIR}/zornavo-${name}.lock"
  if ! flock -n 9; then
    die "'${name}' allaqachon ishlayapti"
  fi
}

read_secret_file() {
  local f="$1"
  [[ -s "$f" ]] || die "secret fayl topilmadi: $f"
  tr -d '\r\n' <"$f"
}

# PostgreSQL paroli (backup roli) — secret fayldan.
load_pg_password() {
  if [[ -n "${PGPASSWORD_FILE:-}" && -z "${PGPASSWORD:-}" ]]; then
    PGPASSWORD="$(read_secret_file "$PGPASSWORD_FILE")"
    export PGPASSWORD
  fi
}

# WAL-G manbasini tanlash: primary (R2, env'da tayyor) yoki secondary (faqat o'qish kaliti bilan).
use_walg_source() {
  local source="${1:-primary}"
  case "$source" in
    primary)
      : "${WALG_S3_PREFIX:?WALG_S3_PREFIX kerak}"
      ;;
    secondary)
      : "${SECONDARY_S3_BUCKET:?}" "${SECONDARY_RO_ACCESS_KEY_ID:?}" "${SECONDARY_RO_SECRET_ACCESS_KEY:?}"
      export WALG_S3_PREFIX="s3://${SECONDARY_S3_BUCKET}/walg/${APP_ENV}"
      export AWS_ACCESS_KEY_ID="$SECONDARY_RO_ACCESS_KEY_ID"
      export AWS_SECRET_ACCESS_KEY="$SECONDARY_RO_SECRET_ACCESS_KEY"
      export AWS_REGION="${SECONDARY_S3_REGION:-us-east-1}"
      if [[ -n "${SECONDARY_S3_ENDPOINT:-}" ]]; then
        export AWS_ENDPOINT="$SECONDARY_S3_ENDPOINT"
      else
        unset AWS_ENDPOINT
      fi
      ;;
    *)
      die "noma'lum manba: $source (primary|secondary)"
      ;;
  esac
}

# Backup skriptlari joylashgan katalog (image'da /opt/zornavo-backup/scripts; drill/lokal sinovda repo yo'li).
BACKUP_SCRIPTS_DIR="${BACKUP_SCRIPTS_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
BACKUP_SQL_DIR="${BACKUP_SQL_DIR:-$(cd "${BACKUP_SCRIPTS_DIR}/.." && pwd)/sql}"

# Faqat zornavo-backups remote'i (WAL-G prefiksi, mantiqiy dump'lar, shartnomalar) — backup tokeni.
# Endpoint: AWS_ENDPOINT (WAL-G bilan bir xil; BACKUP_S3_ENDPOINT yoki R2), bo'lmasa R2_ACCOUNT_ID'dan.
setup_rclone_backup_remote() {
  # Konfiguratsiya fayli ishlatilmaydi (read-only konteyner, HOME yozilmaydi) — remote'lar faqat env'da.
  export RCLONE_CONFIG="${RCLONE_CONFIG:-/dev/null}"
  export RCLONE_CONFIG_R2BACKUP_TYPE=s3
  export RCLONE_CONFIG_R2BACKUP_PROVIDER="${BACKUP_S3_PROVIDER:-Cloudflare}"
  export RCLONE_CONFIG_R2BACKUP_ACCESS_KEY_ID="${AWS_ACCESS_KEY_ID:?}"
  export RCLONE_CONFIG_R2BACKUP_SECRET_ACCESS_KEY="${AWS_SECRET_ACCESS_KEY:?}"
  if [[ -n "${AWS_ENDPOINT:-}" ]]; then
    export RCLONE_CONFIG_R2BACKUP_ENDPOINT="$AWS_ENDPOINT"
  else
    export RCLONE_CONFIG_R2BACKUP_ENDPOINT="https://${R2_ACCOUNT_ID:?}.r2.cloudflarestorage.com"
  fi
  export RCLONE_CONFIG_R2BACKUP_REGION="${AWS_REGION:-auto}"
  export RCLONE_CONFIG_R2BACKUP_FORCE_PATH_STYLE=true
  export RCLONE_CONFIG_R2BACKUP_NO_CHECK_BUCKET=true
}

# rclone remote'lari faqat muhit o'zgaruvchilari orqali (konfiguratsiya fayli diskda yo'q).
setup_rclone_remotes() {
  local r2_endpoint="https://${R2_ACCOUNT_ID:?}.r2.cloudflarestorage.com"

  setup_rclone_backup_remote

  # zornavo-originals — faqat o'qish tokeni
  export RCLONE_CONFIG_R2MEDIA_TYPE=s3
  export RCLONE_CONFIG_R2MEDIA_PROVIDER=Cloudflare
  export RCLONE_CONFIG_R2MEDIA_ACCESS_KEY_ID="${MEDIA_R2_ACCESS_KEY_ID:?}"
  export RCLONE_CONFIG_R2MEDIA_SECRET_ACCESS_KEY="${MEDIA_R2_SECRET_ACCESS_KEY:?}"
  export RCLONE_CONFIG_R2MEDIA_ENDPOINT="$r2_endpoint"
  export RCLONE_CONFIG_R2MEDIA_NO_CHECK_BUCKET=true

  # Ikkinchi provayder — faqat yozish (List + Put) kaliti
  export RCLONE_CONFIG_SECONDARY_TYPE=s3
  export RCLONE_CONFIG_SECONDARY_PROVIDER="${SECONDARY_S3_PROVIDER:-Other}"
  export RCLONE_CONFIG_SECONDARY_ACCESS_KEY_ID="${SECONDARY_WO_ACCESS_KEY_ID:?}"
  export RCLONE_CONFIG_SECONDARY_SECRET_ACCESS_KEY="${SECONDARY_WO_SECRET_ACCESS_KEY:?}"
  export RCLONE_CONFIG_SECONDARY_REGION="${SECONDARY_S3_REGION:?}"
  if [[ -n "${SECONDARY_S3_ENDPOINT:-}" ]]; then
    export RCLONE_CONFIG_SECONDARY_ENDPOINT="$SECONDARY_S3_ENDPOINT"
  fi
  export RCLONE_CONFIG_SECONDARY_NO_CHECK_BUCKET=true
  export RCLONE_CONFIG_SECONDARY_NO_HEAD=true

  # Media nusxasi uchun shifrlangan qatlam (rclone crypt)
  if [[ "${MEDIA_BACKUP_ENCRYPT:-true}" == "true" ]]; then
    local pw salt
    pw="$(read_secret_file "${RCLONE_CRYPT_PASSWORD_FILE:?}")"
    salt="$(read_secret_file "${RCLONE_CRYPT_SALT_FILE:?}")"
    export RCLONE_CONFIG_SECONDARYCRYPT_TYPE=crypt
    export RCLONE_CONFIG_SECONDARYCRYPT_REMOTE="secondary:${SECONDARY_S3_BUCKET:?}/media-crypt"
    RCLONE_CONFIG_SECONDARYCRYPT_PASSWORD="$(rclone obscure "$pw")"
    RCLONE_CONFIG_SECONDARYCRYPT_PASSWORD2="$(rclone obscure "$salt")"
    export RCLONE_CONFIG_SECONDARYCRYPT_PASSWORD RCLONE_CONFIG_SECONDARYCRYPT_PASSWORD2
    export RCLONE_CONFIG_SECONDARYCRYPT_FILENAME_ENCRYPTION=standard
    export RCLONE_CONFIG_SECONDARYCRYPT_DIRECTORY_NAME_ENCRYPTION=true
  fi
}

media_dest() {
  if [[ "${MEDIA_BACKUP_ENCRYPT:-true}" == "true" ]]; then
    printf 'secondarycrypt:'
  else
    printf 'secondary:%s/media/' "${SECONDARY_S3_BUCKET:?}"
  fi
}
