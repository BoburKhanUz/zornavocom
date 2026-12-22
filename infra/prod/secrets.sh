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

# SEC2-N08: .sops.yaml dagi age kalitlari NAMUNA bo'lsa (yoki age public kaliti formatida bo'lmasa) — ishlamaymiz.
# Haqiqiy age public kaliti: "age1" + 58 ta bech32 belgi (qpzry9x8gf2tvdw0s3jn54khce6mua7l).
age_recipients() {
  # Faqat shu muhit qoidasining (path_regex .../<env>.env.sops) blokidagi kalitlar.
  awk -v env="$1" '
    /^[[:space:]]*-[[:space:]]*path_regex:/ { inblock = (index($0, env "\\.env\\.sops") > 0 || index($0, env ".env.sops") > 0) }
    inblock { line = $0; while (match(line, /age1[0-9a-z]+/)) { print substr(line, RSTART, RLENGTH); line = substr(line, RSTART + RLENGTH) } }
  ' "$sops_cfg"
}
assert_real_age_keys() {
  local env="$1" keys bad=0 k
  [[ -f "$sops_cfg" ]] || { echo "XATO: ${sops_cfg} topilmadi" >&2; exit 2; }
  keys="$(age_recipients "$env")"
  if [[ -z "$keys" ]]; then
    echo "XATO: ${sops_cfg} da '${env}' muhiti uchun age kaliti yo'q." >&2
    bad=1
  fi
  for k in $keys; do
    if [[ ! "$k" =~ ^age1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{58}$ ]] || [[ "$k" == *xxxxxxxxxx* ]]; then
      echo "XATO: namuna yoki noto'g'ri age kaliti: ${k}" >&2
      bad=1
    fi
  done
  if [[ "$bad" -ne 0 ]]; then
    cat >&2 <<MSG

infra/.sops.yaml dagi age public kalitlari hali NAMUNA (placeholder). Ular bilan shifrlash/deploy qilish
mumkin emas — sirlarni hech kim ochib bo'lmaydigan "kalit"ga shifrlab qo'yish xavfi bor.
Kalitlarni yarating va .sops.yaml ga qo'ying (infra/README.md — "age kalitlari", infra/SECURITY.md 3.2):
  age-keygen -o zornavo-owner.agekey        # egasining offline kaliti, "Public key: age1..." ni oling
  # server kaliti: bootstrap.sh /etc/zornavo/age.key ni yaratadi va public kalitini chiqaradi
  # (qo'lda: age-keygen -y /etc/zornavo/age.key)
MSG
    exit 2
  fi
}
assert_real_age_keys "$env_name"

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
