#!/usr/bin/env bash
# Cloudflare R2 kalitlarini production sirlariga xavfsiz kiritish (docs/DEPLOY-SHARED-SERVER.md, 2-qadam).
#
#   sudo -u deploy bash set-r2-keys.sh [chiqish-fayl]
#
# Nima qiladi: joriy shifrlangan faylni GitHub'dan oladi, kalitlarni so'raydi (ekranga chiqmaydi), har birini R2'da
# sinaydi va HAMMASI ishlasagina yangi shifrlangan fayl yozadi. Ochiq matn faqat tmpfs'da, ish tugagach o'chadi.
# Serverdagi ishlayotgan xizmatlarga tegmaydi: o'zgarish fayl GitHub'ga yuklanib, deploy bo'lgandan keyin kuchga kiradi.
set -euo pipefail
umask 077
export LC_ALL=C

repo_raw="${SET_R2_SOURCE:-https://raw.githubusercontent.com/BoburKhanUz/zornavocom/main}"
out="${1:-/tmp/production.env.sops}"
work_root="${SET_R2_WORKDIR:-/run/zornavo}"
export SOPS_AGE_KEY_FILE="${SOPS_AGE_KEY_FILE:-/etc/zornavo/age.key}"

die() { echo "XATO: $*" >&2; exit 1; }
for c in sops curl openssl; do command -v "$c" >/dev/null || die "$c o'rnatilmagan"; done
[[ -r "$SOPS_AGE_KEY_FILE" ]] || die "server kaliti o'qilmaydi. Buyruqni 'sudo -u deploy bash ...' bilan ishga tushiring"
[[ -w "$work_root" ]] || die "${work_root} yozib bo'lmaydi. Buyruqni 'sudo -u deploy bash ...' bilan ishga tushiring"
[[ -n "${SET_R2_WORKDIR:-}" || "$(stat -f -c %T "$work_root")" == "tmpfs" ]] || die "${work_root} tmpfs emas"

work="$(mktemp -d "${work_root}/r2.XXXXXX")"
trap 'rm -rf -- "$work"' EXIT

mkdir -p "${work}/prod/secrets"
curl -fsSL "${repo_raw}/infra/.sops.yaml" -o "${work}/.sops.yaml" || die "GitHub'dan .sops.yaml olinmadi"
enc="${work}/prod/secrets/production.env.sops"
curl -fsSL "${repo_raw}/infra/prod/secrets/production.env.sops" -o "$enc" || die "GitHub'dan sirlar fayli olinmadi"
plain="${work}/plain.env"
sops --config "${work}/.sops.yaml" --decrypt --input-type dotenv --output-type dotenv "$enc" >"$plain" \
  || die "sirlar fayli ochilmadi"

ask() { # ask <o'zgaruvchi> <savol> <regex> <maxfiy: 1|0>
  local value
  while true; do
    if [[ "$4" == 1 ]]; then read -rsp "$2: " value </dev/tty && echo "  (${#value} belgi)"; else read -rp "$2: " value </dev/tty; fi
    value="${value//[[:space:]]/}"
    [[ "$value" =~ $3 ]] && break
    echo "  Noto'g'ri ko'rinishda, qaytadan kiriting." >&2
  done
  printf -v "$1" '%s' "$value"
}

# s3 <kalit> <sir> <metod> <yo'l> [curl argumentlari] -> HTTP kodi. Kalitlar argv'da emas, stdin konfiguratsiyasida.
s3() {
  local id="$1" secret="$2" method="$3" path="$4"
  shift 4
  printf 'user = "%s:%s"\n' "$id" "$secret" \
    | curl -sS -K - --aws-sigv4 "aws:amz:auto:s3" -m 30 -o "${work}/resp" -w '%{http_code}' -X "$method" "$@" \
      "${endpoint}/${path}" || true
}

failed=0
report() { if [[ "$1" == 1 ]]; then echo "  OK    $2"; else echo "  XATO  $2 (HTTP $3)"; failed=1; fi; }

check_rw() { # yozish -> o'chirish: faqat shu skript yaratgan vaqtinchalik sinov fayli
  local id="$1" secret="$2" bucket="$3" key code
  key="healthcheck/set-r2-keys-$(openssl rand -hex 8)"
  code="$(s3 "$id" "$secret" PUT "${bucket}/${key}" --data-binary 'ok' -H 'Content-Type: text/plain')"
  if [[ "$code" == 200 ]]; then
    code="$(s3 "$id" "$secret" DELETE "${bucket}/${key}")"
    [[ "$code" == 204 || "$code" == 200 ]] && { report 1 "${bucket}: yozish va o'chirish"; return; }
  fi
  report 0 "${bucket}: yozish va o'chirish" "$code"
}
check_list() {
  local code
  code="$(s3 "$1" "$2" GET "$3?list-type=2&max-keys=1")"
  if [[ "$code" == 200 ]]; then report 1 "$3: o'qish"; else report 0 "$3: o'qish" "$code"; fi
}

echo "Kalitlar yozilayotganda ekranda ko'rinmaydi. Nusxalab qo'ying va Enter bosing."
echo
ask account "Account ID (32 belgi)" '^[0-9a-f]{32}$' 0
endpoint="${SET_R2_ENDPOINT:-https://${account}.r2.cloudflarestorage.com}"
declare -A id secret
v=''
for t in "app:1) zornavo-app" "backup:2) zornavo-backup" "ro:3) zornavo-media-ro"; do
  k="${t%%:*}"
  ask v "${t#*:}: Access Key ID" '^[0-9a-f]{32}$' 1; id[$k]="$v"
  ask v "${t#*:}: Secret Access Key" '^[0-9a-f]{64}$' 1; secret[$k]="$v"
done

echo
echo "R2'da tekshirilmoqda..."
echo "zornavo-app:"
for b in media originals uploads private backups; do check_rw "${id[app]}" "${secret[app]}" "zornavo-$b"; done
echo "zornavo-backup:"
check_rw "${id[backup]}" "${secret[backup]}" zornavo-backups
echo "zornavo-media-ro:"
for b in originals backups; do check_list "${id[ro]}" "${secret[ro]}" "zornavo-$b"; done
[[ "$failed" == 0 ]] || die "ba'zi kalitlar ishlamadi, fayl O'ZGARTIRILMADI. Shu natijani yuboring (unda maxfiy narsa yo'q)."

set_v() { # qiymatlar faqat [0-9a-f] yoki true/false — maxsus belgi yo'q
  grep -v "^$1=" "$plain" >"${plain}.new" || true
  printf '%s=%s\n' "$1" "$2" >>"${plain}.new"
  mv -f "${plain}.new" "$plain"
}
set_v R2_ACCOUNT_ID "$account"
set_v APP_R2_ACCESS_KEY_ID "${id[app]}"
set_v APP_R2_SECRET_ACCESS_KEY "${secret[app]}"
set_v BACKUP_R2_ACCESS_KEY_ID "${id[backup]}"
set_v BACKUP_R2_SECRET_ACCESS_KEY "${secret[backup]}"
set_v MEDIA_R2_RO_ACCESS_KEY_ID "${id[ro]}"
set_v MEDIA_R2_RO_SECRET_ACCESS_KEY "${secret[ro]}"
# Baza zaxirasi (WAL arxivi) endi haqiqiy omborga yoziladi.
set_v WALG_ARCHIVE_DISABLED false

new="${work}/new.sops"
sops --config "${work}/.sops.yaml" --encrypt --input-type dotenv --output-type dotenv \
  --filename-override prod/secrets/production.env.sops "$plain" >"$new"
grep -q '^sops_version=' "$new" || die "shifrlash tasdiqlanmadi"
for s in "${secret[@]}" "${id[@]}"; do ! grep -qF "$s" "$new" || die "faylda ochiq kalit qoldi"; done
sops --config "${work}/.sops.yaml" --decrypt --input-type dotenv --output-type dotenv "$new" | cmp -s - "$plain" \
  || die "shifrlangan fayl qayta ochilmadi"
rm -f -- "$out"
install -m 0644 "$new" "$out"

echo
echo "Worker holati: WORKER_ENABLED=$(sed -n 's/^WORKER_ENABLED=//p' "$plain" | tail -1)"
echo "TAYYOR: ${out} (shifrlangan, GitHub'ga yuklasa bo'ladi)"
