#!/usr/bin/env bash
# Cloudflare Authenticated Origin Pulls (global) CA sertifikatini yuklab oladi va tekshiradi.
# Traefik shu CA bilan Cloudflare'ning mijoz sertifikatini tekshiradi (mTLS):
# origin'ga Cloudflare'dan boshqa hech kim TLS orqali ulana olmaydi.
#
# Foydalanish: fetch-origin-pull-ca.sh [chiqish-fayli]
#   standart: /opt/zornavo/infra/prod/traefik/certs/origin-pull-ca.pem
# Cloudflare CA'ni almashtirsa: EXPECTED_SHA256 ni yangilang yoki zonaga xos AOP sertifikatiga o'ting (README).
set -euo pipefail

URL="${AOP_CA_URL:-https://developers.cloudflare.com/ssl/static/authenticated_origin_pull_ca.pem}"
# origin-pull.cloudflare.net, amal qilish muddati 2029-11-01
EXPECTED_SHA256="${AOP_CA_SHA256:-9A:1A:C2:B4:BE:15:F9:F2:7E:EE:20:A7:34:CB:A4:E9:89:8F:61:00:1B:3B:D7:C8:4B:69:B5:6A:3E:25:A2:B9}"
OUT="${1:-/opt/zornavo/infra/prod/traefik/certs/origin-pull-ca.pem}"

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

curl -fsSL --retry 3 --max-time 30 -o "$tmp" "$URL"
fp="$(openssl x509 -in "$tmp" -noout -fingerprint -sha256 | sed 's/^.*=//')"
if [[ "$fp" != "$EXPECTED_SHA256" ]]; then
  echo "XATO: CA barmoq izi kutilganidan farq qiladi: ${fp}" >&2
  echo "Cloudflare hujjatlarini tekshiring va AOP_CA_SHA256 ni yangilang." >&2
  exit 1
fi
end="$(openssl x509 -in "$tmp" -noout -enddate | sed 's/^notAfter=//')"
install -D -m 0644 "$tmp" "$OUT"
echo "OK: ${OUT} (amal qiladi: ${end})"
