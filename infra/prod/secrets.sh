#!/usr/bin/env bash
# Muhit sirlarini sops + age bilan boshqarish (lokal kompyuterda yoki serverda).
#
#   secrets.sh encrypt <env> <ochiq-fayl>   ochiq dotenv'ni shifrlab secrets/<env>.env.sops ga yozadi
#   secrets.sh edit <env>                   shifrlangan faylni $EDITOR'da xavfsiz tahrirlash
#   secrets.sh decrypt <env> <chiqish>      shifrdan chiqarish (faqat serverda/tmpfs'ga!)
#   secrets.sh check <env>                  fayl shifrlanganini va kerakli kalitlar borligini tekshirish
#
# Talablar: sops >= 3.9, age. Shifrdan chiqarish uchun SOPS_AGE_KEY_FILE (yoki ~/.config/sops/age/keys.txt).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
infra="$(cd "${here}/.." && pwd)"
sops_cfg="${infra}/.sops.yaml"

usage() { sed -n '2,10p' "$0"; exit 1; }
[[ $# -ge 2 ]] || usage
cmd="$1"
env_name="$2"
case "$env_name" in production|staging) ;; *) echo "muhit: production|staging" >&2; exit 1 ;; esac
enc="${here}/secrets/${env_name}.env.sops"

command -v sops >/dev/null || { echo "sops o'rnatilmagan" >&2; exit 1; }

required_keys=(
  POSTGRES_SUPERUSER_PASSWORD PG_MIGRATOR_PASSWORD PG_APP_PASSWORD PG_READONLY_PASSWORD
  PG_BACKUP_PASSWORD PG_EXPORTER_PASSWORD PG_PGBOUNCER_AUTH_PASSWORD REDIS_PASSWORD
  MEILI_MASTER_KEY JWT_ACCESS_SECRET JWT_REFRESH_SECRET OTP_SECRET CDN_SIGNING_SECRET
  FIELD_ENCRYPTION_KEYS R2_ACCOUNT_ID WALG_LIBSODIUM_KEY BACKUP_AGE_RECIPIENTS
  IMAGE_REGISTRY TELEGRAM_ALERT_BOT_TOKEN TELEGRAM_ALERT_CHAT_ID GRAFANA_ADMIN_PASSWORD
  METRICS_TOKEN
)

case "$cmd" in
  encrypt)
    [[ $# -eq 3 ]] || usage
    plain="$3"
    [[ -f "$plain" ]] || { echo "fayl topilmadi: $plain" >&2; exit 1; }
    tmp="$(mktemp "${enc}.XXXXXX")"
    # --filename-override: .sops.yaml'dagi path_regex mos kelishi uchun
    sops --config "$sops_cfg" --encrypt --input-type dotenv --output-type dotenv \
      --filename-override "prod/secrets/${env_name}.env.sops" "$plain" >"$tmp"
    mv -f "$tmp" "$enc"
    echo "shifrlandi: ${enc}. Ochiq faylni o'chiring: shred -u ${plain}"
    ;;
  edit)
    sops --config "$sops_cfg" --input-type dotenv --output-type dotenv "$enc"
    ;;
  decrypt)
    [[ $# -eq 3 ]] || usage
    out="$3"
    umask 077
    tmp="$(mktemp "${out}.XXXXXX")"
    sops --config "$sops_cfg" --decrypt --input-type dotenv --output-type dotenv "$enc" >"$tmp"
    mv -f "$tmp" "$out"
    ;;
  check)
    grep -q '^sops_version=' "$enc" || { echo "XATO: ${enc} sops bilan shifrlanmagan!" >&2; exit 1; }
    missing=0
    for k in "${required_keys[@]}"; do
      grep -q "^${k}=" "$enc" || { echo "yo'q: ${k}" >&2; missing=1; }
    done
    [[ "$missing" -eq 0 ]] && echo "OK: ${enc}"
    exit "$missing"
    ;;
  *) usage ;;
esac
