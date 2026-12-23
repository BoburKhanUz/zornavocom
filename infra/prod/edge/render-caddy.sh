#!/usr/bin/env bash
# Umumiy edge Caddy uchun Zornavo sayt faylini yaratadi (zornavo.caddy.tmpl -> stdout).
# Odatda `deploy.sh <env> edge-site` chaqiradi (qiymatlarni shifrdan chiqarilgan .env'dan oladi).
#
# Muhit o'zgaruvchilari:
#   DOMAIN                  asosiy domen (standart zornavo.com; PUBLIC_DOMAIN ham qabul qilinadi)
#   EDGE_CLOUDFLARE         true — DNS Cloudflare orqali (proxied): klient IP CF-Connecting-IP'dan,
#                           faqat Cloudflare manzilidan kelganda. false (standart) — oddiy DNS.
#   EDGE_CLOUDFLARE_STRICT  true — Cloudflare'ni chetlab kelgan so'rovlarga 403 (faqat EDGE_CLOUDFLARE=true bilan)
#   EDGE_UPSTREAM           Traefik manzili (standart zornavo-traefik:80 = EDGE_UPSTREAM_ALIAS:80)
#   MONITORING_ENABLED      false bo'lmasa grafana.* va status.* ham qo'shiladi
#   OBSERVABILITY_ENABLED   true bo'lsa errors.* (GlitchTip) qo'shiladi
#   CF_IPS_FILE             Cloudflare CIDR ro'yxati (qatorma-qator). Bo'sh — traefik/dynamic/cloudflare.yml
#   EDGE_TLS_INTERNAL       true — `tls internal` (faqat lokal sinov uchun!)
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
tmpl="${here}/zornavo.caddy.tmpl"

die() { echo "render-caddy: XATO: $*" >&2; exit 1; }
is_true() { [[ "${1,,}" == "true" || "$1" == "1" || "${1,,}" == "yes" ]]; }

domain="${DOMAIN:-${PUBLIC_DOMAIN:-zornavo.com}}"
[[ "$domain" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || die "noto'g'ri DOMAIN: ${domain}"
alias="${EDGE_UPSTREAM_ALIAS:-zornavo-traefik}"
upstream="${EDGE_UPSTREAM:-${alias}:80}"
[[ "$upstream" =~ ^[A-Za-z0-9._-]+:[0-9]{1,5}$ ]] || die "noto'g'ri EDGE_UPSTREAM: ${upstream}"

cloudflare=false strict=false
is_true "${EDGE_CLOUDFLARE:-false}" && cloudflare=true
if is_true "${EDGE_CLOUDFLARE_STRICT:-false}"; then
  [[ "$cloudflare" == true ]] || die "EDGE_CLOUDFLARE_STRICT=true faqat EDGE_CLOUDFLARE=true bilan"
  strict=true
fi

hosts=("$domain" "api.${domain}" "artist.${domain}" "leybl.${domain}" "label.${domain}" "admin.${domain}")
if [[ "${MONITORING_ENABLED:-true}" != "false" ]]; then
  hosts+=("grafana.${domain}" "status.${domain}")
fi
if is_true "${OBSERVABILITY_ENABLED:-false}"; then
  hosts+=("errors.${domain}")
fi
sites="$(IFS=,; printf '%s' "${hosts[*]}" | sed 's/,/, /g')"

cf_ranges=""
if [[ "$cloudflare" == true ]]; then
  src="${CF_IPS_FILE:-}"
  if [[ -z "$src" ]]; then
    src="$(mktemp)"
    trap 'rm -f "$src"' EXIT
    # cloudflare-ips.sh write-traefik yangilab turadigan, git'dagi ro'yxat
    awk '/# BEGIN CLOUDFLARE IPS/{f=1; next} /# END CLOUDFLARE IPS/{f=0} f{sub(/^[ \t]*- */, ""); print}' \
      "${here}/../traefik/dynamic/cloudflare.yml" >"$src"
  fi
  while IFS= read -r cidr; do
    cidr="${cidr//[[:space:]]/}"
    [[ -z "$cidr" ]] && continue
    [[ "$cidr" =~ ^[0-9a-fA-F:.]+/[0-9]{1,3}$ ]] || die "Cloudflare ro'yxatida noto'g'ri qator: ${cidr}"
    cf_ranges+="${cf_ranges:+ }${cidr}"
  done <"$src"
  [[ -n "$cf_ranges" ]] || die "Cloudflare IP ro'yxati bo'sh (${src})"
fi

mode="EDGE_CLOUDFLARE=${cloudflare}"
[[ "$strict" == true ]] && mode+=", EDGE_CLOUDFLARE_STRICT=true"
tls_line=""
is_true "${EDGE_TLS_INTERNAL:-false}" && { tls_line="	tls internal"; mode+=", tls internal (LOKAL SINOV)"; }

awk -v cf="$cloudflare" -v strict="$strict" -v tls="$tls_line" \
    -v sites="$sites" -v dom="$domain" -v up="$upstream" -v ranges="$cf_ranges" -v mode="$mode" \
    -v note="deploy.sh edge-site yaratgan. Qo'lda o'zgartirmang — infra/prod/edge/zornavo.caddy.tmpl." '
  function sub_all(s, from, to,   out, i) {
    out = ""
    while ((i = index(s, from)) > 0) { out = out substr(s, 1, i - 1) to; s = substr(s, i + length(from)) }
    return out s
  }
  /^[ \t]*# >>> / { blk = $3; keep = (blk == "cloudflare" && cf == "true") || (blk == "cloudflare-strict" && strict == "true") || (blk == "direct" && cf != "true"); inblk = 1; next }
  /^[ \t]*# <<< / { inblk = 0; next }
  inblk && !keep { next }
  /^[ \t]*__TLS__[ \t]*$/ { if (tls != "") print tls; next }
  {
    l = $0
    l = sub_all(l, "__GENERATED_NOTE__", note)
    l = sub_all(l, "__SITES__", sites)
    l = sub_all(l, "__DOMAIN__", dom)
    l = sub_all(l, "__UPSTREAM__", up)
    l = sub_all(l, "__CF_RANGES__", ranges)
    l = sub_all(l, "__MODE__", mode)
    print l
  }
' "$tmpl"
