#!/usr/bin/env bash
# Origin himoyasi: 80/443 portlariga faqat Cloudflare IP'laridan ruxsat.
#
# MUHIM: Docker e'lon qilingan (published) portlar ufw'ni chetlab o'tadi, shuning uchun qoidalar
# iptables DOCKER-USER zanjiriga qo'yiladi (ipset bilan). Ro'yxat https://www.cloudflare.com/ips-v4|v6
# dan olinadi; yuklab olish xato bo'lsa eski ro'yxat saqlanadi (hech qachon "hammaga ochiq" bo'lmaydi).
#
# Foydalanish (root):
#   cloudflare-ips.sh apply                    ipset'larni yangilash + DOCKER-USER qoidalari
#   cloudflare-ips.sh remove                   qoidalarni olib tashlash (80/443 hammaga ochiq bo'ladi)
#   cloudflare-ips.sh write-traefik <fayl>...  BEGIN/END CLOUDFLARE IPS bloklarini yangilash
#                                              (traefik.yml trustedIPs + dynamic/cloudflare.yml allowlist)
#   cloudflare-ips.sh show                     joriy ro'yxat
# systemd: zornavo-cloudflare-firewall.service (boot va docker restart'da) + haftalik timer.
set -euo pipefail

V4_URL="https://www.cloudflare.com/ips-v4"
V6_URL="https://www.cloudflare.com/ips-v6"
CACHE_DIR="${CACHE_DIR:-/var/lib/zornavo/cloudflare}"
PORTS=(80 443)
CHAIN=ZORNAVO-CF

log() { echo "cloudflare-ips: $*" >&2; }

fetch_list() {
  local url="$1" out="$2" family="$3" tmp
  tmp="$(mktemp)"
  if curl -fsSL --retry 3 --max-time 20 "$url" -o "$tmp"; then
    local re
    if [[ "$family" == 4 ]]; then
      re='^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$'
    else
      re='^[0-9a-fA-F:]+/[0-9]{1,3}$'
    fi
    # Har bir qator CIDR bo'lishi va ro'yxat bo'sh bo'lmasligi shart
    if [[ -s "$tmp" ]] && ! grep -Evq "$re" <(grep -v '^$' "$tmp"); then
      grep -v '^$' "$tmp" >"$out"
      rm -f "$tmp"
      return 0
    fi
    log "ogohlantirish: ${url} kutilmagan formatda"
  else
    log "ogohlantirish: ${url} yuklab olinmadi"
  fi
  rm -f "$tmp"
  [[ -s "$out" ]] || { log "XATO: kesh ham yo'q (${out})"; return 1; }
  log "keshdagi ro'yxat ishlatiladi: ${out}"
}

refresh_cache() {
  mkdir -p "$CACHE_DIR"
  fetch_list "$V4_URL" "${CACHE_DIR}/ips-v4" 4
  fetch_list "$V6_URL" "${CACHE_DIR}/ips-v6" 6
}

load_ipset() {
  local name="$1" family="$2" file="$3" tmpset="${1}-new"
  ipset create -exist "$name" hash:net family "$family"
  ipset create -exist "$tmpset" hash:net family "$family"
  ipset flush "$tmpset"
  while IFS= read -r cidr; do
    [[ -n "$cidr" ]] && ipset add -exist "$tmpset" "$cidr"
  done <"$file"
  ipset swap "$tmpset" "$name"
  ipset destroy "$tmpset"
}

ext_iface() {
  local i
  i="${EXT_IFACE:-$(ip -o route show default | awk '{print $5; exit}')}"
  [[ -n "$i" ]] || { log "XATO: tashqi interfeys aniqlanmadi (EXT_IFACE bering)"; exit 1; }
  printf '%s' "$i"
}

apply_rules() {
  local ipt="$1" set="$2" iface="$3" port
  if ! "$ipt" -nL DOCKER-USER >/dev/null 2>&1; then
    log "${ipt}: DOCKER-USER zanjiri yo'q (Docker ishlamayaptimi?) — o'tkazib yuborildi"
    return 0
  fi
  "$ipt" -N "$CHAIN" 2>/dev/null || true
  "$ipt" -F "$CHAIN"
  "$ipt" -A "$CHAIN" -m set --match-set "$set" src -j RETURN
  "$ipt" -A "$CHAIN" -j DROP
  for port in "${PORTS[@]}"; do
    local rule=(-i "$iface" -p tcp -m conntrack --ctorigdstport "$port" --ctdir ORIGINAL -j "$CHAIN")
    "$ipt" -C DOCKER-USER "${rule[@]}" 2>/dev/null || "$ipt" -I DOCKER-USER 1 "${rule[@]}"
  done
}

remove_rules() {
  local ipt="$1" iface="$2" port
  "$ipt" -nL DOCKER-USER >/dev/null 2>&1 || return 0
  for port in "${PORTS[@]}"; do
    while "$ipt" -D DOCKER-USER -i "$iface" -p tcp -m conntrack --ctorigdstport "$port" --ctdir ORIGINAL -j "$CHAIN" 2>/dev/null; do :; done
  done
  "$ipt" -F "$CHAIN" 2>/dev/null || true
  "$ipt" -X "$CHAIN" 2>/dev/null || true
}

write_traefik() {
  local file="$1" tmp
  [[ -f "$file" ]] || { log "fayl yo'q: $file"; exit 1; }
  tmp="$(mktemp)"
  awk -v v4="${CACHE_DIR}/ips-v4" -v v6="${CACHE_DIR}/ips-v6" '
    /# BEGIN CLOUDFLARE IPS/ {
      print; indent = $0; sub(/#.*/, "", indent)
      while ((getline l < v4) > 0) if (l != "") print indent "- " l
      while ((getline l < v6) > 0) if (l != "") print indent "- " l
      skip = 1; next
    }
    /# END CLOUDFLARE IPS/ { skip = 0 }
    !skip { print }
  ' "$file" >"$tmp"
  if cmp -s "$tmp" "$file"; then
    log "${file} o'zgarmadi"
    rm -f "$tmp"
  else
    cat "$tmp" >"$file"
    rm -f "$tmp"
    log "${file} yangilandi — o'zgarishni git'ga commit qiling va Traefik'ni qayta ishga tushiring"
  fi
}

[[ $# -ge 1 ]] || { sed -n '2,15p' "$0"; exit 1; }

case "$1" in
  apply)
    [[ "$(id -u)" -eq 0 ]] || { log "root kerak"; exit 1; }
    refresh_cache
    iface="$(ext_iface)"
    load_ipset cf4 inet "${CACHE_DIR}/ips-v4"
    load_ipset cf6 inet6 "${CACHE_DIR}/ips-v6"
    apply_rules iptables cf4 "$iface"
    apply_rules ip6tables cf6 "$iface"
    log "tayyor: ${iface} orqali 80/443 faqat Cloudflare'dan ($(wc -l <"${CACHE_DIR}/ips-v4") v4, $(wc -l <"${CACHE_DIR}/ips-v6") v6)"
    ;;
  remove)
    [[ "$(id -u)" -eq 0 ]] || { log "root kerak"; exit 1; }
    iface="$(ext_iface)"
    remove_rules iptables "$iface"
    remove_rules ip6tables "$iface"
    log "qoidalar olib tashlandi"
    ;;
  write-traefik)
    [[ $# -ge 2 ]] || { log "fayl yo'lini bering"; exit 1; }
    shift
    refresh_cache
    for f in "$@"; do
      grep -q '# BEGIN CLOUDFLARE IPS' "$f" || { log "XATO: ${f} da BEGIN CLOUDFLARE IPS belgisi yo'q"; exit 1; }
      write_traefik "$f"
    done
    ;;
  show)
    refresh_cache
    cat "${CACHE_DIR}/ips-v4" "${CACHE_DIR}/ips-v6"
    ;;
  *) sed -n '2,15p' "$0"; exit 1 ;;
esac
