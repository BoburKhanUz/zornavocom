#!/usr/bin/env bash
# Serverdagi deploy skripti (GitHub Actions SSH orqali chaqiradi; qo'lda ham ishlatsa bo'ladi).
#
#   deploy.sh <env> deploy <image-tag>   yangi versiya: pull -> migrate -> navbatma-navbat almashtirish (uzilishsiz)
#                                        -> health -> (xato bo'lsa rollback)
#   deploy.sh <env> rollback             oldingi muvaffaqiyatli versiyaga qaytish
#   deploy.sh <env> render               faqat sirlarni /run/zornavo/<env>/ ga chiqarish (reboot'dan keyin)
#   deploy.sh <env> up                   joriy versiyani qayta ko'tarish (render + up -d)
#   deploy.sh <env> status               holat
#   deploy.sh <env> edge-site [fayl|-]   umumiy edge Caddy uchun sayt fayli (ZORNAVO_EDGE=caddy):
#                                        standart /run/zornavo/<env>/zornavo.caddy, `-` — stdout
#   deploy.sh <env> compose <args...>    docker compose deploy bilan AYNAN bir xil fayllar/profillar/env bilan
#                                        (exec, logs, run ...). Masalan: deploy.sh production compose logs -f api
#
# <env>: production | staging.  Rol (ZORNAVO_ROLE): all (standart) | app | db
# Rejimlar (.env yoki muhit o'zgaruvchisi; docs/DEPLOY-SHARED-SERVER.md):
#   ZORNAVO_EDGE=caddy     80/443 boshqa loyiha bilan umumiy Caddy'da: compose.edge.yml + traefik/traefik.edge.yml
#   ZORNAVO_PRESET=small   ~8 GB umumiy server uchun xotira chegaralari: presets/compose.small.yml
#   MONITORING_ENABLED=false  compose.monitoring.yml ulanmaydi (small preset'da standart)
#
# Joylashuv: /opt/zornavo/infra/{prod,backup,server} (CI rsync qiladi), holat: /opt/zornavo/state/<env>/
# Sirlar: infra/prod/secrets/<env>.env.sops -> /run/zornavo/<env>/ (tmpfs, faqat deploy foydalanuvchisi)
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
ENV_NAME="${1:-}"
ACTION="${2:-}"
TAG_ARG="${3:-}"

case "$ENV_NAME" in production|staging) ;; *) sed -n '2,22p' "$0"; exit 1 ;; esac

ROLE="${ZORNAVO_ROLE:-all}"
STATE_DIR="${ZORNAVO_STATE_DIR:-/opt/zornavo/state}/${ENV_NAME}"
RUN_DIR="${ZORNAVO_RUN_DIR:-/run/zornavo}/${ENV_NAME}"
SECRETS_DIR="${RUN_DIR}/secrets"
ENV_FILE="${RUN_DIR}/${ENV_NAME}.env"
TAG_FILE="${STATE_DIR}/image-tag.env"
RUNTIME_DIR="${ZORNAVO_RUNTIME_DIR:-/opt/zornavo/runtime}"
export SOPS_AGE_KEY_FILE="${SOPS_AGE_KEY_FILE:-/etc/zornavo/age.key}"
export ZORNAVO_SECRETS_DIR="$SECRETS_DIR"
export ZORNAVO_RUNTIME_DIR="$RUNTIME_DIR"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-300}"

log() { printf '%s [deploy:%s] %s\n' "$(date -u +%H:%M:%S)" "$ENV_NAME" "$*" >&2; }
die() { log "XATO: $*"; exit 1; }

mkdir -p "$STATE_DIR" "$RUNTIME_DIR/traefik/dynamic"
# status/compose faqat o'qiydi yoki foydalanuvchi buyrug'ini bajaradi (masalan `logs -f`) — deploy'ni bloklamasin.
if [[ "$ACTION" != "status" && "$ACTION" != "compose" ]]; then
  exec 9>"${STATE_DIR}/deploy.lock"
  flock -n 9 || die "boshqa deploy ishlayapti"
fi

# Rejim qiymatlari: avval muhit o'zgaruvchisi (qo'lda sinash uchun), keyin shifrdan chiqarilgan .env.
edge_mode() {
  local v="${ZORNAVO_EDGE:-$(env_get ZORNAVO_EDGE)}"
  case "$v" in
    ""|none) printf 'none' ;;
    caddy) printf 'caddy' ;;
    *) die "noma'lum ZORNAVO_EDGE: ${v} (bo'sh | none | caddy)" ;;
  esac
}

preset() {
  local v="${ZORNAVO_PRESET:-$(env_get ZORNAVO_PRESET)}"
  case "$v" in
    ""|default) printf 'default' ;;
    small) printf 'small' ;;
    *) die "noma'lum ZORNAVO_PRESET: ${v} (bo'sh | default | small)" ;;
  esac
}

# Monitoring (Prometheus, Grafana, Loki, Alloy, cAdvisor, Uptime Kuma ~2-3 GB): standart yoqiq,
# small preset'da o'chiq (aniq MONITORING_ENABLED=true bilan yoqiladi).
monitoring_enabled() {
  local v="${MONITORING_ENABLED:-$(env_get MONITORING_ENABLED)}"
  if [[ -z "$v" ]]; then
    [[ "$(preset)" == "small" ]] && v=false || v=true
  fi
  [[ "$v" == "true" ]]
}

compose_files() {
  local files=()
  case "$ROLE" in
    all) files=("${here}/docker-compose.yml" "${here}/compose.db.yml") ;;
    app) files=("${here}/docker-compose.yml") ;;
    db)  files=("${here}/compose.db.yml" "${here}/compose.db-host.yml") ;;
    *) die "noma'lum ZORNAVO_ROLE: $ROLE" ;;
  esac
  if [[ "$ROLE" != "db" ]]; then
    monitoring_enabled && files+=("${here}/compose.monitoring.yml")
    [[ "$(edge_mode)" == "caddy" ]] && files+=("${here}/compose.edge.yml")
  fi
  if [[ "$(preset)" == "small" ]]; then
    # Preset bitta serverdagi to'liq stack uchun (api/web/... va postgres bir joyda).
    [[ "$ROLE" == "all" ]] || die "ZORNAVO_PRESET=small faqat ZORNAVO_ROLE=all bilan"
    files+=("${here}/presets/compose.small.yml")
  fi
  printf -- '-f %s ' "${files[@]}"
}

dc() {
  # Noto'g'ri ZORNAVO_EDGE/ZORNAVO_PRESET asosiy jarayonda to'xtatsin (pastdagi $(...) subshell'da die faqat subshell'ni tugatadi).
  edge_mode >/dev/null
  if [[ "$(preset)" == "small" && "$ROLE" != "all" ]]; then
    die "ZORNAVO_PRESET=small faqat ZORNAVO_ROLE=all bilan"
  fi
  local files
  read -r -a files <<<"$(compose_files)"
  clamav_compose_files
  local profiles=()
  if [[ "$(env_get WORKER_ENABLED)" == "true" && "$ROLE" != "db" ]]; then
    profiles+=(--profile worker)
  fi
  # Ixtiyoriy o'z serverimizdagi GlitchTip (xatolarni kuzatish), docs/OBSERVABILITY.md.
  if [[ "$(env_get OBSERVABILITY_ENABLED)" == "true" && "$ROLE" != "db" ]]; then
    profiles+=(--profile observability)
  fi
  local env_files=(--env-file "$ENV_FILE")
  [[ -f "$TAG_FILE" ]] && env_files+=(--env-file "$TAG_FILE")
  docker compose --project-directory "$here" "${env_files[@]}" "${files[@]}" "${profiles[@]}" "$@"
}

# --- ClamAV rejimi (docs/CLAMAV.md) -----------------------------------------------------------------------
# CLAMAV_MODE=daemon (standart): doimiy `clamav` konteyneri. CLAMAV_MODE=ondemand: clamd worker ichida faqat kerak
# bo'lganda (compose.clamav-ondemand.yml qo'shiladi). dc() ichidan chaqiriladi va uning `files` massiviga yozadi.
# small preset'da standart — ondemand (doimiy ~1 GB RAM tejaladi); aniq CLAMAV_MODE=daemon bilan qaytariladi.
clamav_mode() {
  local mode
  mode="$(env_get CLAMAV_MODE)"
  if [[ -z "$mode" ]]; then
    [[ "$(preset)" == "small" ]] && mode=ondemand || mode=daemon
  fi
  printf '%s' "$mode"
}

clamav_compose_files() {
  local mode
  mode="$(clamav_mode)"
  case "$mode" in
    daemon) ;;
    ondemand)
      [[ "$ROLE" == "db" ]] && return 0
      files+=(-f "${here}/compose.clamav-ondemand.yml")
      # Override fayl small preset'dan keyin ulanadi va uning worker limitini bosadi: kichik server uchun
      # worker (~1.5 GB) + clamd (~1.1 GB). .env'da aniq qiymat bo'lsa, o'shanisi ishlaydi.
      if [[ "$(preset)" == "small" && -z "$(env_get WORKER_MEMORY_LIMIT_ONDEMAND)" ]]; then
        export WORKER_MEMORY_LIMIT_ONDEMAND=2560M
      fi
      ;;
    *) die "noma'lum CLAMAV_MODE: ${mode} (daemon | ondemand)" ;;
  esac
  return 0
}

# ondemand'ga o'tilganda avvalgi doimiy `clamav` konteyneri (endi o'chiq profilda) to'xtatiladi — RAM bo'shaydi.
clamav_cleanup() {
  [[ "$(clamav_mode)" == "ondemand" && "$ROLE" != "db" ]] || return 0
  local ids project
  project="$(env_get COMPOSE_PROJECT_NAME)"
  ids="$(docker ps -aq --filter "label=com.docker.compose.project=${project:-zornavo}" --filter "label=com.docker.compose.service=clamav")"
  [[ -z "$ids" ]] && return 0
  log "CLAMAV_MODE=ondemand: doimiy clamav konteyneri to'xtatiladi"
  # shellcheck disable=SC2086 # bir nechta ID — alohida argumentlar
  docker rm -f $ids >/dev/null
}
# ----------------------------------------------------------------------------------------------------------

env_get() {
  # .env faylidan bitta qiymatni o'qish (source qilinmaydi — xavfsizroq)
  local key="$1"
  [[ -f "$ENV_FILE" ]] || return 0
  sed -n "s/^${key}=//p" "$ENV_FILE" | tail -n1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

write_secret() {
  local name="$1" value="$2"
  [[ -n "$value" ]] || die "sir bo'sh: ${name}"
  printf '%s' "$value" >"${SECRETS_DIR}/${name}.tmp"
  chmod 0444 "${SECRETS_DIR}/${name}.tmp"
  mv -f "${SECRETS_DIR}/${name}.tmp" "${SECRETS_DIR}/${name}"
}

write_secret_optional() {
  if [[ -n "$2" ]]; then write_secret "$1" "$2"; else rm -f "${SECRETS_DIR}/$1"; fi
}

# Reboot'dan keyin Docker sirlardan oldin ishga tushsa, yo'q bind-mount fayllari o'rniga root egaligida bo'sh papkalar
# yaratadi (/run/zornavo/<env>/secrets/pgbouncer_userlist/) — deploy foydalanuvchisi ularga yoza olmaydi. Bunday qoldiq
# chetga suriladi (o'zinikimas papkani o'chira olmaymiz, lekin /run/zornavo bizniki — nomini almashtirish mumkin).
reclaim_run_dir() {
  [[ -d "$RUN_DIR" ]] || return 0
  [[ -O "$RUN_DIR" && ( ! -d "$SECRETS_DIR" || -O "$SECRETS_DIR" ) \
    && -z "$(find "$SECRETS_DIR" -mindepth 1 -maxdepth 1 -type d -print -quit 2>/dev/null)" ]] && return 0
  if [[ -n "$(find "$RUN_DIR" ! -type d -print -quit 2>/dev/null)" ]]; then
    die "${RUN_DIR} ichida begona papka bor, lekin fayllar ham bor — qo'lda tekshiring: sudo ls -lAR ${RUN_DIR}"
  fi
  mv -T "$RUN_DIR" "${RUN_DIR}.stale-$(date +%s)" \
    || die "Docker yaratgan bo'sh papkalarni surib bo'lmadi: sudo find ${RUN_DIR%/*} -mindepth 1 -depth -type d -empty -delete"
  log "reboot qoldig'i (bo'sh papkalar) chetga surildi: ${RUN_DIR}"
}

render() {
  local enc="${here}/secrets/${ENV_NAME}.env.sops"
  [[ -f "$enc" ]] || die "shifrlangan fayl yo'q: ${enc}"
  [[ -r "$SOPS_AGE_KEY_FILE" ]] || die "age kaliti o'qilmaydi: ${SOPS_AGE_KEY_FILE}"
  reclaim_run_dir
  install -d -m 0700 "$RUN_DIR"
  install -d -m 0711 "$SECRETS_DIR"
  if [[ "$(stat -f -c %T "$RUN_DIR")" != "tmpfs" ]]; then
    log "OGOHLANTIRISH: ${RUN_DIR} tmpfs emas — sirlar diskka yozilmoqda"
  fi
  "${here}/secrets.sh" decrypt "$ENV_NAME" "$ENV_FILE"
  chmod 0600 "$ENV_FILE"
  edge_mode >/dev/null
  preset >/dev/null

  # Konteynerlarga fayl ko'rinishida beriladigan sirlar (env'da ko'rinmasligi uchun)
  write_secret pg_superuser_password "$(env_get POSTGRES_SUPERUSER_PASSWORD)"
  write_secret pg_migrator_password "$(env_get PG_MIGRATOR_PASSWORD)"
  write_secret pg_app_password "$(env_get PG_APP_PASSWORD)"
  write_secret pg_readonly_password "$(env_get PG_READONLY_PASSWORD)"
  write_secret pg_backup_password "$(env_get PG_BACKUP_PASSWORD)"
  write_secret pg_exporter_password "$(env_get PG_EXPORTER_PASSWORD)"
  write_secret pg_pgbouncer_auth_password "$(env_get PG_PGBOUNCER_AUTH_PASSWORD)"
  write_secret pgbouncer_userlist "\"pgbouncer_auth\" \"$(env_get PG_PGBOUNCER_AUTH_PASSWORD)\""
  write_secret walg_libsodium_key "$(env_get WALG_LIBSODIUM_KEY)"
  write_secret rclone_crypt_password "$(env_get RCLONE_CRYPT_PASSWORD)"
  write_secret rclone_crypt_salt "$(env_get RCLONE_CRYPT_SALT)"
  # Faqat monitoring stack'i (alertmanager, grafana) uchun: o'chiq bo'lsa (small preset standarti) majburiy emas —
  # aks holda Telegram ops-boti va Grafana parolisiz birinchi deploy "sir bo'sh" bilan to'xtardi.
  if monitoring_enabled; then
    write_secret telegram_alert_bot_token "$(env_get TELEGRAM_ALERT_BOT_TOKEN)"
    write_secret grafana_admin_password "$(env_get GRAFANA_ADMIN_PASSWORD)"
  else
    write_secret_optional telegram_alert_bot_token "$(env_get TELEGRAM_ALERT_BOT_TOKEN)"
    write_secret_optional grafana_admin_password "$(env_get GRAFANA_ADMIN_PASSWORD)"
  fi
  # Prometheus -> API /metrics (Bearer). API'ga esa env orqali (METRICS_TOKEN) beriladi.
  local metrics_token
  metrics_token="$(env_get METRICS_TOKEN)"
  [[ ${#metrics_token} -ge 32 ]] || die "METRICS_TOKEN kamida 32 belgi bo'lishi shart (openssl rand -hex 32)"
  write_secret metrics_token "$metrics_token"

  render_traefik
  render_pgbouncer_tls
  # Bu fayllarda sir yo'q; konteynerlar (root emas yoki cap_drop: ALL) ularni server umask'idan qat'i nazar o'qiy olsin.
  chmod -R u=rwX,go=rX "${RUNTIME_DIR}/traefik" "${RUNTIME_DIR}/pgbouncer"
  check_tls_files
  log "sirlar tayyor: ${RUN_DIR}"
}

# Traefik dynamic/ papkasini kuzatib turadi: fayllar o'chirilib qayta yozilsa, orada u middleware'larsiz konfiguratsiyani
# o'qib, router'larni ~2 soniyaga o'chirib qo'yardi (404). Shu sabab fayllar chetda yig'iladi va faqat o'zgargani,
# bittadan, atomik (mv) almashtiriladi.
render_traefik() {
  local mode live="${RUNTIME_DIR}/traefik/dynamic" dyn="${RUNTIME_DIR}/traefik/.dynamic.new"
  mkdir -p "$live"
  rm -rf "$dyn"
  mkdir -p "$dyn"
  if [[ "$(edge_mode)" == "caddy" ]]; then
    render_traefik_edge "$dyn"
    render_allowlist
    publish_traefik_dynamic "$dyn" "$live"
    return 0
  fi
  mode="$(env_get TLS_MODE)"
  mode="${mode:-origin}"
  [[ -f "${here}/traefik/modes/${mode}.yml" ]] || die "noma'lum TLS_MODE: ${mode}"
  cp "${here}"/traefik/dynamic/*.yml "$dyn/"
  cp "${here}/traefik/modes/${mode}.yml" "${dyn}/zz-mode.yml"
  # Authenticated Origin Pulls CA (zonaga xos CA tavsiya etiladi — SECURITY.md)
  local ca
  ca="$(aop_ca_file)"
  sed -i "s|/etc/traefik/certs/origin-pull-ca.pem|/etc/traefik/certs/${ca}|" "${dyn}/tls.yml"
  render_allowlist
  publish_traefik_dynamic "$dyn" "$live"
}

publish_traefik_dynamic() {
  local src="$1" live="$2" f name
  for f in "$src"/*.yml; do
    name="$(basename "$f")"
    cmp -s "$f" "${live}/${name}" && continue
    cp "$f" "${live}/.${name}.tmp"
    chmod 0644 "${live}/.${name}.tmp"
    mv -f "${live}/.${name}.tmp" "${live}/${name}"
  done
  # Endi kerak bo'lmaganlari (rejim almashgan yoki uzilib qolgan deploydan qolgan zz-roll-*.yml).
  for f in "$live"/*.yml; do
    name="$(basename "$f")"
    [[ "$name" == "zz-allowlist.yml" || -e "${src}/${name}" ]] || rm -f "$f"
  done
  rm -rf "$src"
}

# EDGE rejimi (ZORNAVO_EDGE=caddy): TLS Caddy'da. Cloudflare-only, AOP (mTLS), sertifikat rejimi va
# CF-Connecting-IP bo'yicha chastota cheklovi ishlatilmaydi; o'rniga traefik/edge/*.yml (X-Forwarded-For, depth 1).
# Statik konfiguratsiya: traefik/traefik.edge.yml, forwardedHeaders.trustedIPs = EDGE_PROXY_CIDRS.
render_traefik_edge() {
  local dyn="$1" f name cidrs cidr block=""
  for f in "${here}"/traefik/dynamic/*.yml; do
    name="$(basename "$f")"
    case "$name" in cloudflare.yml|tls.yml|ratelimit.yml) continue ;; esac
    cp "$f" "$dyn/"
  done
  cp "${here}"/traefik/edge/*.yml "$dyn/"

  cidrs="$(edge_proxy_cidrs)"
  IFS=',' read -r -a list <<<"$cidrs"
  for cidr in "${list[@]}"; do
    block+="        - ${cidr}"$'\n'
  done
  awk -v block="$block" '
    /# BEGIN EDGE PROXY CIDRS/ { print; printf "%s", block; skip = 1; next }
    /# END EDGE PROXY CIDRS/ { skip = 0 }
    !skip { print }
  ' "${here}/traefik/traefik.edge.yml" >"${RUNTIME_DIR}/traefik/.traefik.edge.yml.tmp"
  mv -f "${RUNTIME_DIR}/traefik/.traefik.edge.yml.tmp" "${RUNTIME_DIR}/traefik/traefik.edge.yml"
}

# Caddy turgan tarmoq(lar): Traefik X-Forwarded-* ga, API esa X-Forwarded-For hop'iga shu yerdan ishonadi.
edge_proxy_cidrs() {
  local v cidr out=""
  v="$(env_get EDGE_PROXY_CIDRS)"
  v="${v:-172.18.0.0/16}"
  IFS=',' read -r -a list <<<"$v"
  for cidr in "${list[@]}"; do
    cidr="${cidr// /}"
    [[ -z "$cidr" ]] && continue
    [[ "$cidr" =~ ^[0-9a-fA-F:.]+/[0-9]{1,3}$ ]] || die "EDGE_PROXY_CIDRS'da noto'g'ri qiymat: ${cidr}"
    out+="${out:+,}${cidr}"
  done
  [[ -n "$out" ]] || die "EDGE_PROXY_CIDRS bo'sh"
  printf '%s' "$out"
}

edge_network() {
  local n
  n="$(env_get EDGE_NETWORK)"
  printf '%s' "${n:-edge_default}"
}

# Umumiy edge tarmog'i boshqa loyihaning compose stack'i (/opt/edge) yaratadi — biz uni yaratmaymiz.
check_edge_network() {
  [[ "$ROLE" == "db" || "$(edge_mode)" != "caddy" ]] && return 0
  local net
  net="$(edge_network)"
  docker network inspect "$net" >/dev/null 2>&1 \
    || die "ZORNAVO_EDGE=caddy, lekin '${net}' Docker tarmog'i yo'q. Edge Caddy ishlayaptimi? Tekshirish:
    docker inspect edge-caddy-1 --format '{{range \$k,\$v := .NetworkSettings.Networks}}{{\$k}} {{end}}'
  va EDGE_NETWORK ni shu tarmoq nomiga o'rnating (secrets.sh edit ${ENV_NAME}). Tarmoqni o'zimiz yaratmaymiz."
}

aop_ca_file() {
  local ca
  ca="$(env_get AOP_CA_FILE)"
  ca="${ca:-origin-pull-ca.pem}"
  [[ "$ca" =~ ^[A-Za-z0-9._-]+\.pem$ ]] || die "AOP_CA_FILE noto'g'ri (faqat traefik/certs/ ichidagi *.pem nomi): ${ca}"
  printf '%s' "$ca"
}

# PgBouncer client TLS (API <-> PgBouncer). DB alohida serverda bo'lsa yoqing: PGBOUNCER_CLIENT_TLS=true,
# sertifikatlar: infra/prod/pgbouncer/certs/server.crt + server.key (SECURITY.md -> "PgBouncer TLS").
render_pgbouncer_tls() {
  local out="${RUNTIME_DIR}/pgbouncer" certs="${here}/pgbouncer/certs"
  mkdir -p "$out"
  # DIQQAT: bu fayl pgbouncer.ini oxirida, [pgbouncer] bo'limi ichida %include qilinadi. Unga `[pgbouncer]` sarlavhasi
  # YOZILMAYDI: takror sarlavha yuqoridagi barcha sozlamalarni standartga qaytaradi (listen_addr yo'qoladi, port ochilmaydi).
  if [[ "$(env_get PGBOUNCER_CLIENT_TLS)" == "true" ]]; then
    [[ "$ROLE" == "app" ]] || [[ -s "${certs}/server.crt" && -s "${certs}/server.key" ]] \
      || die "PGBOUNCER_CLIENT_TLS=true, lekin ${certs}/server.crt yoki server.key yo'q"
    cat >"${out}/.tls.tmp" <<'INI'
; deploy.sh yaratadi (PGBOUNCER_CLIENT_TLS=true). Qo'lda o'zgartirmang.
client_tls_sslmode = require
client_tls_cert_file = /etc/pgbouncer/certs/server.crt
client_tls_key_file = /etc/pgbouncer/certs/server.key
client_tls_protocols = tlsv1.2,tlsv1.3
INI
  else
    cat >"${out}/.tls.tmp" <<'INI'
; deploy.sh yaratadi. PgBouncer client TLS o'chiq (bitta server: trafik faqat ichki docker tarmog'ida).
client_tls_sslmode = disable
INI
  fi
  # Konteynerdagi `postgres` foydalanuvchisi o'qiy olishi shart (server umask'i 027/077 bo'lsa ham).
  chmod 0644 "${out}/.tls.tmp"
  mv -f "${out}/.tls.tmp" "${out}/pgbouncer-tls.ini"
  # Konfiguratsiya o'zgarsa compose konteynerni qayta yaratadi (bind-mount fayl mazmuni o'zgarganini o'zi sezmaydi).
  PGBOUNCER_CONFIG_HASH="$(cat "${here}/pgbouncer/pgbouncer.ini" "${out}/pgbouncer-tls.ini" | sha256sum | cut -c1-16)"
  export PGBOUNCER_CONFIG_HASH
}

render_allowlist() {
  local list ranges="" ip
  list="$(env_get ADMIN_ALLOWLIST)"
  if [[ -z "$list" ]]; then
    ranges='          - "0.0.0.0/0"
          - "::/0"'
  else
    IFS=',' read -r -a ips <<<"$list"
    for ip in "${ips[@]}"; do
      ip="${ip// /}"
      [[ "$ip" =~ ^[0-9a-fA-F:.]+(/[0-9]{1,3})?$ ]] || die "ADMIN_ALLOWLIST'da noto'g'ri qiymat: ${ip}"
      ranges+="          - \"${ip}\""$'\n'
    done
  fi
  cat >"${RUNTIME_DIR}/traefik/dynamic/.allowlist.tmp" <<YAML
# deploy.sh yaratadi (ADMIN_ALLOWLIST). Qo'lda o'zgartirmang.
http:
  middlewares:
    admin-allowlist:
      ipAllowList:
        ipStrategy:
          depth: 1
        sourceRange:
${ranges}
YAML
  mv -f "${RUNTIME_DIR}/traefik/dynamic/.allowlist.tmp" "${RUNTIME_DIR}/traefik/dynamic/zz-allowlist.yml"
}

check_tls_files() {
  [[ "$ROLE" == "db" ]] && return 0
  # Edge rejimida TLS umumiy Caddy'da (Let's Encrypt) — Origin sertifikati va AOP CA kerak emas.
  [[ "$(edge_mode)" == "caddy" ]] && return 0
  local certs="${here}/traefik/certs"
  local ca
  ca="$(aop_ca_file)"
  [[ -s "${certs}/${ca}" ]] \
    || die "Cloudflare origin-pull CA yo'q (${certs}/${ca}): infra/server/fetch-origin-pull-ca.sh yoki SECURITY.md -> zonaga xos AOP"
  if [[ "$(env_get TLS_MODE)" != "letsencrypt" ]]; then
    [[ -s "${certs}/origin.pem" && -s "${certs}/origin.key" ]] \
      || die "Cloudflare Origin sertifikati yo'q: ${certs}/origin.pem va origin.key (README -> TLS)"
  fi
}

current_tag() { sed -n 's/^IMAGE_TAG=//p' "$TAG_FILE" 2>/dev/null || true; }
previous_tag() { cat "${STATE_DIR}/previous-tag" 2>/dev/null || true; }

# Ikkinchi argument — ishlab turgan zornavo-pg tegi (keep_pg_tag), bo'sh bo'lsa postgres ham IMAGE_TAG'dan olinadi.
set_tag() {
  local tag="$1" pg="${2:-}"
  [[ "$tag" =~ ^[A-Za-z0-9._-]{1,128}$ ]] || die "noto'g'ri image tag: ${tag}"
  {
    printf 'IMAGE_TAG=%s\n' "$tag"
    [[ -z "$pg" ]] || printf 'PG_IMAGE_TAG=%s\n' "$pg"
  } >"${TAG_FILE}.tmp"
  mv -f "${TAG_FILE}.tmp" "$TAG_FILE"
}

kept_pg_tag() { sed -n 's/^PG_IMAGE_TAG=//p' "$TAG_FILE" 2>/dev/null || true; }

# PG_IMAGE_TAG sirlarda berilmagan bo'lsa, har deployda faqat teg nomi o'zgargani uchun ham compose postgres'ni qayta
# yaratardi (API shu vaqtda bazasiz qolardi). Yangi teg ostidagi image aynan ishlab turgani bilan bir xil bo'lsa
# (CI o'zgarmagan image'ni qayta yig'maydi), eski teg qoldiriladi va postgres/backup'ga tegilmaydi.
keep_pg_tag() {
  local tag="$1" id ref running wanted registry
  [[ "$ROLE" != "app" && -z "$(env_get PG_IMAGE_TAG)" ]] || { set_tag "$tag"; return 0; }
  set_tag "$tag"
  id="$(dc ps -q postgres 2>/dev/null | head -n 1)"
  [[ -n "$id" ]] || return 0
  registry="$(env_get IMAGE_REGISTRY)"
  read -r running ref < <(docker inspect --format '{{.Image}} {{.Config.Image}}' "$id")
  wanted="$(docker image inspect --format '{{.Id}}' "${registry%/}/zornavo-pg:${tag}" 2>/dev/null || true)"
  [[ -n "$wanted" && "$wanted" == "$running" && "$ref" == "${registry%/}/zornavo-pg:"* ]] || return 0
  [[ "${ref##*:}" == "$tag" ]] && return 0
  log "postgres image'i o'zgarmagan — konteyner qayta yaratilmaydi (zornavo-pg:${ref##*:})"
  set_tag "$tag" "${ref##*:}"
}

# Muvaffaqiyatsiz deploydan keyin teg faylini avvalgi holatga qaytarish (birinchi deployda — o'chirish, aks holda
# `status` va reboot'dagi `up` hech qachon ishga tushmagan versiyani ko'rsatardi/ko'tarardi).
restore_tag() {
  if [[ -n "$1" ]]; then set_tag "$1" "${2:-}"; else rm -f "$TAG_FILE"; fi
}

notify() {
  local token chat
  token="$(env_get TELEGRAM_ALERT_BOT_TOKEN)"
  chat="$(env_get TELEGRAM_ALERT_CHAT_ID)"
  [[ -n "$token" && -n "$chat" ]] || return 0
  curl -fsS --max-time 15 -o /dev/null "https://api.telegram.org/bot${token}/sendMessage" \
    --data-urlencode "chat_id=${chat}" --data-urlencode "text=[zornavo/${ENV_NAME}] $1" || true
}

migrate() {
  [[ "$ROLE" == "db" ]] && return 0
  local pw host url cmd sslmode
  cmd="$(env_get MIGRATE_CMD)"
  pw="$(env_get PG_MIGRATOR_PASSWORD)"
  host="$(env_get PGBOUNCER_HOST)"
  sslmode="$(env_get PGBOUNCER_SSLMODE)"
  url="postgresql://zornavo_migrator:${pw}@${host:-pgbouncer}:6432/zornavo_migrate?schema=public&sslmode=${sslmode:-prefer}"
  log "migratsiya: zornavo-api-migrate image (prisma migrate deploy, zornavo_migrator, PgBouncer session pool)"
  # Runtime api image'ida Prisma CLI yo'q — alohida `migrate` target image (compose `migrate` servisi).
  # URL (parol bilan) `-e KEY` ko'rinishida — qiymat muhitdan olinadi, hostdagi `ps`/audit logida ko'rinmaydi.
  MIGRATE_DATABASE_URL="$url" DATABASE_URL="$url" dc --profile migrate run --rm --no-deps -T \
    -e MIGRATE_DATABASE_URL -e DATABASE_URL -e npm_config_cache=/tmp/.npm \
    migrate sh -c "${cmd:-sh scripts/migrate.sh}"
}

wait_healthy() {
  local deadline=$(( $(date +%s) + HEALTH_TIMEOUT ))
  local unhealthy
  while true; do
    unhealthy="$(dc ps --format '{{.Service}} {{.State}} {{.Health}}' \
      | awk '$2 != "running" || ($3 != "" && $3 != "healthy") {print $1"("$2","$3")"}')"
    [[ -z "$unhealthy" ]] && return 0
    (( $(date +%s) < deadline )) || { log "sog'lom emas: ${unhealthy}"; return 1; }
    sleep 5
  done
}

# API CF-Connecting-IP'ga faqat TRAEFIK_EDGE_IP'dan ishonadi. `edge` tarmog'i sozlamasi o'zgarsa, compose uni qayta
# yaratadi, lekin eski Traefik konteynerini qat'iy manzilsiz ulaydi — bunday holda faqat Traefik qayta yaratiladi.
traefik_edge_ip() {
  local id net
  id="$(dc ps -aq traefik | head -n 1)"
  [[ -n "$id" ]] || return 0
  net="$(env_get COMPOSE_PROJECT_NAME)"
  docker inspect --format "{{with index .NetworkSettings.Networks \"${net:-zornavo}_edge\"}}{{.IPAddress}}{{end}}" "$id"
}

ensure_traefik_ip() {
  local want
  want="$(env_get TRAEFIK_EDGE_IP)"
  want="${want:-172.30.10.2}"
  [[ "$(traefik_edge_ip)" == "$want" ]] && return 0
  log "traefik manzili ${want} emas — konteyner qayta yaratiladi"
  dc up -d --no-deps --force-recreate traefik
  [[ "$(traefik_edge_ip)" == "$want" ]] || die "traefik ${want} manzilini olmadi (edge tarmog'ini tekshiring)"
}

# --- Uzilishsiz almashtirish (infra/README.md -> "Uzilishsiz deploy") ----------------------------------------
# `compose up -d` konteynerni avval to'xtatib, keyin yangisini ishga tushiradi: bitta nusxada ishlaydigan servis yangi
# konteyner "healthy" bo'lguncha (Traefik "starting" konteynerga yo'naltirmaydi) 404/502 beradi. Shu sabab HTTP
# servislar bittadan, avval yangisi ko'tarilib almashtiriladi:
#   1) marshrutlar eski konteyner(lar)ga mahkamlanadi (Traefik file provider: dynamic/zz-roll-<servis>.yml);
#   2) eskisining yonida yangisi ishga tushadi va healthy bo'lishi kutiladi. Bo'lmasa — o'chiriladi, eskisi ishlayveradi;
#   3) marshrutlar yangisiga o'tkaziladi, eskisidagi boshlangan so'rovlar tugaydi, keyin SIGTERM.
# Mahkamlash nima uchun kerak: Traefik konteynerni faqat u o'lgandan keyin ro'yxatdan chiqaradi, API esa SIGTERM'dan
# keyin Redis/bazani HTTP serverdan oldin yopadi — orada kelgan so'rovlar yo'qolardi. Bundan tashqari eski va yangi
# konteyner yorliqlari farq qilsa Traefik ikkalasining router'ini ham o'chirib qo'yadi.
# O'chirish: ROLLING_DEPLOY=false (muhit o'zgaruvchisi) — avvalgi `up -d`.
ROLLING_SERVICES=(api web studio admin)
ROLL_DRAIN_SEC="${ROLL_DRAIN_SEC:-5}"
ROLL_STOP_SEC="${ROLL_STOP_SEC:-30}"
# Yangi nusxaning xotira chegarasi ustiga serverda qolishi shart bo'lgan bo'sh xotira.
ROLL_MEMORY_RESERVE_MB="${ROLL_MEMORY_RESERVE_MB:-256}"

project_name() {
  local p
  p="$(env_get COMPOSE_PROJECT_NAME)"
  printf '%s' "${p:-zornavo}"
}

svc_containers() {
  docker ps -aq --no-trunc --filter "label=com.docker.compose.project=$(project_name)" \
    --filter "label=com.docker.compose.service=$1" --filter "label=com.docker.compose.oneoff=False"
}

container_healthy() {
  local state
  state="$(docker inspect --format '{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{else}}healthy{{end}}' "$1" 2>/dev/null)"
  [[ "$state" == "true healthy" ]]
}

wait_container() {
  local id="$1" restarts deadline=$(( $(date +%s) + HEALTH_TIMEOUT ))
  while ! container_healthy "$id"; do
    restarts="$(docker inspect --format '{{.RestartCount}}' "$id" 2>/dev/null)" || return 1
    (( restarts < 3 )) || { log "konteyner qayta-qayta yiqilyapti"; return 1; }
    (( $(date +%s) < deadline )) || { log "konteyner ${HEALTH_TIMEOUT} s ichida healthy bo'lmadi"; return 1; }
    sleep 1
  done
}

available_mb() { awk '/^MemAvailable:/ {print int($2 / 1024)}' "${MEMINFO_FILE:-/proc/meminfo}"; }

traefik_id() { docker ps -q --filter "label=com.docker.compose.project=$(project_name)" --filter "label=com.docker.compose.service=traefik" | head -n 1; }

# Traefik nechta konfiguratsiyani qo'llagani (metrics entrypoint, faqat konteyner ichidan).
traefik_reloads() {
  local id
  id="$(traefik_id)"
  [[ -n "$id" ]] || return 1
  docker exec "$id" wget -qO- http://127.0.0.1:8899/metrics 2>/dev/null \
    | awk '/^traefik_config_reloads_total/ {n = $2; found = 1} END {if (!found) exit 1; printf "%d", n}'
}

# $1 — o'zgarishdan oldingi hisob. Traefik o'zgarishlarni 2 soniyalik oynaga yig'adi: birinchi yangilanish boshqa
# hodisaniki bo'lishi mumkin, shuning uchun undan keyin ham shu oynadan uzoqroq kutiladi.
wait_traefik_reload() {
  local before="$1" now i
  for ((i = 0; i < 15; i++)); do
    now="$(traefik_reloads)" || return 1
    if (( now > before )); then sleep 3; return 0; fi
    sleep 1
  done
  return 1
}

roll_file() { printf '%s/traefik/dynamic/zz-roll-%s.yml' "$RUNTIME_DIR" "$1"; }
unpin_routes() { rm -f "$(roll_file "$1")"; }
unpin_all() { rm -f "${RUNTIME_DIR}"/traefik/dynamic/zz-roll-*.yml; }

# Konteyner yorliqlaridagi router'larning aynan nusxasi (o'sha rule va middleware'lar), faqat ustuvorligi yuqori va
# manzili — berilgan konteynerlar. Notanish yorliq bo'lsa taxmin qilinmaydi (masalan himoya middleware'i tushib qolmasin).
render_roll_file() {
  local svc="$1" key value name field port="" id ip net
  local -A rule=() entry=() mw=() prio=()
  shift
  while IFS='=' read -r key value; do
    case "$key" in
      traefik.http.routers.*)
        key="${key#traefik.http.routers.}"
        name="${key%%.*}"
        field="${key#*.}"
        [[ "$name" =~ ^[A-Za-z0-9_-]+$ ]] || return 1
        case "$field" in
          rule) rule["$name"]="$value" ;;
          entrypoints) entry["$name"]="$value" ;;
          middlewares) mw["$name"]="$value" ;;
          priority) prio["$name"]="$value" ;;
          service) [[ "$value" == "$svc" ]] || return 1 ;;
          *) return 1 ;;
        esac ;;
      traefik.http.services."${svc}".loadbalancer.server.port) port="$value" ;;
      traefik.http.services."${svc}".loadbalancer.healthcheck.*) ;;
      traefik.enable | "") ;;
      traefik.*) return 1 ;;
    esac
  done < <(docker inspect --format '{{range $k, $v := .Config.Labels}}{{$k}}={{$v}}{{"\n"}}{{end}}' "$1")
  [[ "$port" =~ ^[0-9]+$ ]] && (( ${#rule[@]} > 0 )) || return 1

  printf "# deploy.sh yaratadi va almashtirish tugagach o'chiradi (roll_service). Qo'lda o'zgartirmang.\nhttp:\n  routers:\n"
  for name in "${!rule[@]}"; do
    [[ -n "${entry[$name]:-}" ]] || return 1
    printf "    roll-%s:\n      rule: '%s'\n      service: roll-%s\n      priority: %d\n      entryPoints: [%s]\n" \
      "$name" "${rule[$name]//\'/\'\'}" "$svc" "$(( ${prio[$name]:-${#rule[$name]}} + 100000 ))" "${entry[$name]}"
    if [[ -n "${mw[$name]:-}" ]]; then
      printf '      middlewares:\n'
      while read -r value; do
        [[ "$value" =~ ^[A-Za-z0-9_-]+@file$ ]] || return 1
        printf '        - %s\n' "$value"
      done < <(tr -d ' ' <<<"${mw[$name]}" | tr ',' '\n')
    fi
  done
  printf '  services:\n    roll-%s:\n      loadBalancer:\n        servers:\n' "$svc"
  # Manzil aynan `edge` tarmog'idan (nom emas): API X-Forwarded-For'ga faqat Traefik'ning shu tarmoqdagi IP'sidan ishonadi.
  net="$(project_name)_edge"
  for id in "$@"; do
    ip="$(docker inspect --format "{{with index .NetworkSettings.Networks \"${net}\"}}{{.IPAddress}}{{end}}" "$id")"
    [[ -n "$ip" ]] || return 1
    printf '          - url: "http://%s:%s"\n' "$ip" "$port"
  done
}

pin_routes() {
  local svc="$1" file tmp before
  file="$(roll_file "$svc")"
  tmp="$(dirname "$file")/.roll-${svc}.tmp"
  before="$(traefik_reloads)" || return 1
  render_roll_file "$@" >"$tmp" || { rm -f "$tmp"; return 1; }
  cmp -s "$tmp" "$file" && { rm -f "$tmp"; return 0; }
  chmod 0644 "$tmp"
  mv -f "$tmp" "$file"
  wait_traefik_reload "$before"
}

# Bitta servisni almashtiradi. 0 — almashtirildi yoki bu yo'l kerak emas/mumkin emas (qolganini keyingi `up -d` qiladi),
# 1 — yangi versiya ishga tushmadi, eskisi ishlab turibdi.
roll_service() {
  local svc="$1" cfg hash image want limit free id new victim before pinned=true
  local -a stale=() current=()
  cfg="$(dc config "$svc")" || return 1
  hash="$(dc config --hash "$svc" | awk -v s="$svc" '$1 == s {print $2}')"
  image="$(awk -v s="  ${svc}:" '/^  [^ ]/ {in_svc = ($0 == s)} in_svc && /^    image: / {print $2; exit}' <<<"$cfg")"
  want="$(awk -v s="  ${svc}:" '/^  [^ ]/ {in_svc = ($0 == s)} in_svc && /^      replicas: / {gsub(/"/, "", $2); print $2; exit}' <<<"$cfg")"
  want="${want:-1}"
  [[ -n "$hash" && -n "$image" && "$want" =~ ^[1-9][0-9]*$ ]] || return 0
  image="$(docker image inspect --format '{{.Id}}' "$image" 2>/dev/null)" || return 0

  while read -r id; do
    [[ -n "$id" ]] || continue
    if [[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.config-hash"}} {{.Image}}' "$id")" != "${hash} ${image}" ]]; then
      if container_healthy "$id"; then stale+=("$id"); fi
    elif container_healthy "$id"; then
      current+=("$id")
    fi
  done < <(svc_containers "$svc")
  # Almashtiradigan (ishlab turgan eski) konteyner yo'q: birinchi o'rnatish, o'zgarishsiz qayta deploy yoki servis o'chiq.
  (( ${#stale[@]} > 0 )) || return 0

  if (( ${#current[@]} < want )); then
    limit="$(docker inspect --format '{{.HostConfig.Memory}}' "${stale[0]}")"
    limit=$(( limit > 0 ? limit / 1048576 : 512 ))
    free="$(available_mb)"
    if (( free < limit + ROLL_MEMORY_RESERVE_MB )); then
      log "${svc}: bo'sh xotira yetarli emas (${free} MB < ${limit} + ${ROLL_MEMORY_RESERVE_MB} MB) — odatdagi almashtirish, qisqa uzilish bo'ladi"
      return 0
    fi
  fi

  # Uzilib qolgan deploydan qolgan yarim nusxalar yangi nusxa hisobini buzmasin.
  while read -r id; do
    [[ -n "$id" && " ${stale[*]} ${current[*]} " != *" ${id} "* ]] && docker rm -f "$id" >/dev/null
  done < <(svc_containers "$svc")

  log "${svc}: almashtirilmoqda (eski: ${#stale[@]}, yangi: ${#current[@]}/${want})"
  if ! pin_routes "$svc" "${stale[@]}"; then
    pinned=false
    unpin_routes "$svc"
    log "OGOHLANTIRISH: ${svc}: Traefik marshrutini mahkamlab bo'lmadi — ayrim so'rovlar uzilishi mumkin"
  fi
  while (( ${#stale[@]} > 0 )); do
    if (( ${#current[@]} < want )); then
      new=""
      if dc up -d --no-deps --no-recreate --scale "${svc}=$(( ${#stale[@]} + ${#current[@]} + 1 ))" "$svc"; then
        while read -r id; do
          [[ -n "$id" && " ${stale[*]} ${current[*]} " != *" ${id} "* ]] && new="$id"
        done < <(svc_containers "$svc")
      fi
      if [[ -z "$new" ]] || ! wait_container "$new"; then
        log "${svc}: yangi versiya ishga tushmadi — o'chiriladi, eskisi ishlayapti"
        if [[ -n "$new" ]]; then
          docker logs --tail 80 "$new" >&2 || true
          docker rm -f "$new" >/dev/null || true
        fi
        unpin_routes "$svc"
        return 1
      fi
      current+=("$new")
    fi
    victim="${stale[0]}"
    stale=("${stale[@]:1}")
    if "$pinned" && ! pin_routes "$svc" "${current[@]}" "${stale[@]}"; then
      pinned=false
      unpin_routes "$svc"
      log "OGOHLANTIRISH: ${svc}: Traefik marshrutini yangi versiyaga o'tkazib bo'lmadi — ayrim so'rovlar uzilishi mumkin"
    fi
    sleep "$ROLL_DRAIN_SEC"
    before="$(traefik_reloads)" || before=""
    docker stop -t "$ROLL_STOP_SEC" "$victim" >/dev/null || true
    docker rm -f "$victim" >/dev/null || return 1
  done
  # Traefik'ning docker provider'i eski konteynerni ro'yxatdan chiqargach vaqtinchalik marshrut olib tashlanadi.
  if "$pinned" && [[ -n "$before" ]]; then wait_traefik_reload "$before" || true; fi
  unpin_routes "$svc"
  log "${svc}: almashtirildi"
}

roll_services() {
  local svc name running=false
  local -a deps=()
  [[ "${ROLLING_DEPLOY:-true}" == "true" ]] || { log "ROLLING_DEPLOY=false — odatdagi almashtirish"; return 0; }
  for svc in "${ROLLING_SERVICES[@]}"; do
    [[ -z "$(svc_containers "$svc")" ]] || running=true
  done
  "$running" || return 0
  trap unpin_all EXIT
  # Yangi versiya tayanadigan servislar (redis, meilisearch, traefik ...) undan oldin yangilanadi. Worker — oxirida.
  while read -r name; do
    [[ " ${ROLLING_SERVICES[*]} worker " == *" ${name} "* ]] || deps+=("$name")
  done < <(dc config --services)
  (( ${#deps[@]} == 0 )) || dc up -d "${deps[@]}" || return 1
  for svc in "${ROLLING_SERVICES[@]}"; do
    roll_service "$svc" || return 1
  done
}
# ----------------------------------------------------------------------------------------------------------

# Muvaffaqiyatsiz bo'lsa 1 qaytaradi (deploy() rollback qiladi). `if` ichida chaqirilganda `set -e` ishlamaydi —
# shuning uchun har bir qadam aniq tekshiriladi.
do_up() {
  check_edge_network
  if [[ "$ROLE" == "all" || "$ROLE" == "db" ]]; then
    # DB qatlami avval (postgres -> pgbouncer), keyin ilovalar
    dc up -d --remove-orphans postgres pgbouncer || return 1
  fi
  if [[ "$ROLE" != "db" ]]; then
    roll_services || return 1
  fi
  dc up -d --remove-orphans || return 1
  [[ "$ROLE" == "db" ]] || ensure_traefik_ip
  clamav_cleanup
}

deploy() {
  local new_tag="$1" old_tag old_pg
  [[ -n "$new_tag" ]] || die "image tag kerak"
  render
  check_edge_network
  old_tag="$(current_tag)"
  old_pg="$(kept_pg_tag)"
  log "deploy: ${old_tag:-<none>} -> ${new_tag} (edge: $(edge_mode), preset: $(preset))"
  set_tag "$new_tag"

  # migrate image'i ham qolganlari bilan parallel yuklanadi (ketma-ket bo'lsa deploy bir necha daqiqaga uzayardi).
  local -a pull_profiles=()
  [[ "$ROLE" == "db" ]] || pull_profiles=(--profile migrate)
  if ! dc "${pull_profiles[@]}" pull --quiet; then
    log "pull muvaffaqiyatsiz — eski versiya qoladi"
    restore_tag "$old_tag" "$old_pg"
    notify "❌ Deploy ${new_tag}: image pull xato, eski versiya (${old_tag}) qoldi"
    exit 1
  fi

  keep_pg_tag "$new_tag"

  if [[ "$ROLE" != "app" ]]; then
    # --wait: migratsiya postgres (birinchi ishga tushishda initdb + rollar) va pgbouncer haqiqatan tayyor
    # bo'lgandan keyin boshlanadi.
    dc up -d --wait --wait-timeout "$HEALTH_TIMEOUT" postgres pgbouncer \
      || { dc logs --no-color --tail 40 pgbouncer >&2 || true # sababi deploy logida ko'rinsin (postgres logi emas: SQL'da parol bo'lishi mumkin)
           restore_tag "$old_tag" "$old_pg"; notify "❌ Deploy ${new_tag}: postgres/pgbouncer sog'lom emas"; die "postgres/pgbouncer sog'lom emas"; }
  fi
  if ! migrate; then
    restore_tag "$old_tag" "$old_pg"
    notify "❌ Deploy ${new_tag}: migratsiya xato, eski versiya (${old_tag}) qoldi. Baza holatini tekshiring!"
    die "migratsiya xato"
  fi

  if do_up && wait_healthy; then
    [[ -n "$old_tag" && "$old_tag" != "$new_tag" ]] && printf '%s\n' "$old_tag" >"${STATE_DIR}/previous-tag"
    printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$new_tag" >>"${STATE_DIR}/history.log"
    prune_old_images
    log "muvaffaqiyatli: ${new_tag}"
    notify "✅ Deploy muvaffaqiyatli: ${new_tag}"
    return 0
  fi

  log "health check muvaffaqiyatsiz — rollback: ${old_tag:-<none>}"
  dc ps >&2 || true
  dc logs --tail 80 api >&2 || true
  if [[ -n "$old_tag" ]]; then
    set_tag "$old_tag" "$old_pg"
    { do_up && wait_healthy; } || log "rollback'dan keyin ham sog'lom emas!"
    notify "⚠️ Deploy ${new_tag} health check'dan o'tmadi — ${old_tag} ga qaytarildi. Eslatma: migratsiyalar qaytarilmaydi (expand/contract)."
  else
    notify "❌ Deploy ${new_tag} health check'dan o'tmadi; qaytariladigan oldingi versiya yo'q."
  fi
  exit 1
}

# --- Eski Zornavo image'larini tozalash (docs/DEPLOY-SHARED-SERVER.md -> "Disk va CPU himoyasi") -------------
# Server boshqa loyiha bilan umumiy: FAQAT ${IMAGE_REGISTRY}/zornavo-* repolari ko'riladi. `docker system prune`,
# global `docker image prune -a` va `docker builder prune` ATAYIN ishlatilmaydi (boshqa loyihaning image/kesh'i).
# Saqlanadi: history.log'dagi oxirgi IMAGE_KEEP ta turli teg (joriy + oldingilar, rollback uchun), previous-tag,
# PG_IMAGE_TAG (sirlardagi yoki keep_pg_tag qoldirgani). IMAGE_KEEP=0 — tozalash o'chiq. Konteyner ishlatayotgan image `docker image rm` (-f siz) bilan
# o'chmaydi — xato e'tiborsiz qoldiriladi.
ZORNAVO_IMAGE_REPOS=(zornavo-api zornavo-api-migrate zornavo-worker zornavo-web zornavo-studio zornavo-admin zornavo-pg)

prune_old_images() {
  local keep registry tag repo removed=0 id digests
  keep="${IMAGE_KEEP:-$(env_get IMAGE_KEEP)}"
  keep="${keep:-3}"
  [[ "$keep" =~ ^[0-9]+$ ]] || { log "IMAGE_KEEP noto'g'ri (${keep}) — image tozalash o'tkazib yuborildi"; return 0; }
  (( keep > 0 )) || return 0
  registry="$(env_get IMAGE_REGISTRY)"
  registry="${registry%/}"
  [[ -n "$registry" ]] || { log "IMAGE_REGISTRY bo'sh — image tozalash o'tkazib yuborildi"; return 0; }
  [[ -s "${STATE_DIR}/history.log" ]] || return 0

  local -A protect=()
  while read -r tag; do
    [[ -n "$tag" ]] && protect["$tag"]=1
  done < <(awk '{print $2}' "${STATE_DIR}/history.log" | tac | awk 'NF && !seen[$0]++' | head -n "$keep")
  for tag in "$(current_tag)" "$(previous_tag)" "$(env_get PG_IMAGE_TAG)" "$(kept_pg_tag)"; do
    [[ -n "$tag" ]] && protect["$tag"]=1
  done

  for repo in "${ZORNAVO_IMAGE_REPOS[@]}"; do
    while read -r tag; do
      [[ -z "$tag" || "$tag" == "<none>" || -n "${protect[$tag]:-}" ]] && continue
      docker image rm "${registry}/${repo}:${tag}" >/dev/null 2>&1 && removed=$((removed + 1))
    done < <(docker image ls --format '{{.Tag}}' "${registry}/${repo}" 2>/dev/null)
  done
  # Tegsiz (dangling) qolganlar: faqat RepoDigests'i bizning repoga tegishlilari (boshqa loyihaniki tegilmaydi).
  while read -r id; do
    [[ -n "$id" ]] || continue
    digests="$(docker image inspect --format '{{range .RepoDigests}}{{.}} {{end}}' "$id" 2>/dev/null || true)"
    for repo in "${ZORNAVO_IMAGE_REPOS[@]}"; do
      if [[ " ${digests}" == *" ${registry}/${repo}@"* ]]; then
        docker image rm "$id" >/dev/null 2>&1 && removed=$((removed + 1))
        break
      fi
    done
  done < <(docker image ls -q --no-trunc --filter dangling=true 2>/dev/null)
  log "eski image'lar: ${removed} ta o'chirildi (saqlanadi: ${!protect[*]})"
  return 0
}

# Umumiy edge Caddy uchun sayt fayli (infra/prod/edge/zornavo.caddy.tmpl). Egasi uni /opt/edge/sites/ ga
# ko'chiradi va `sudo /opt/edge/reload.sh` qiladi — biz boshqa loyihaning fayllariga yozmaymiz.
edge_site() {
  local out="${1:-${RUN_DIR}/zornavo.caddy}" cf_tmp tmp
  [[ "$(edge_mode)" == "caddy" ]] || log "OGOHLANTIRISH: ZORNAVO_EDGE=caddy emas — fayl baribir yaratiladi"
  cf_tmp="$(mktemp)"
  tmp="$(mktemp)"
  # Cloudflare ro'yxati: cloudflare.com/ips (cloudflare-ips.sh, kesh state papkasida); bo'lmasa git'dagi ro'yxat.
  if [[ "$(env_get EDGE_CLOUDFLARE)" == "true" ]]; then
    if ! CACHE_DIR="${STATE_DIR}/cloudflare" "${here}/../server/cloudflare-ips.sh" show >"$cf_tmp" 2>/dev/null; then
      log "Cloudflare ro'yxati yuklab olinmadi — traefik/dynamic/cloudflare.yml'dagi ro'yxat ishlatiladi"
      : >"$cf_tmp"
    fi
  fi
  [[ -s "$cf_tmp" ]] || { rm -f "$cf_tmp"; cf_tmp=""; }
  if ! DOMAIN="$(env_get DOMAIN)" PUBLIC_DOMAIN="$(env_get PUBLIC_DOMAIN)" \
    EDGE_CLOUDFLARE="$(env_get EDGE_CLOUDFLARE)" EDGE_CLOUDFLARE_STRICT="$(env_get EDGE_CLOUDFLARE_STRICT)" \
    EDGE_UPSTREAM_ALIAS="$(env_get EDGE_UPSTREAM_ALIAS)" EDGE_UPSTREAM="" \
    MONITORING_ENABLED="$(monitoring_enabled && echo true || echo false)" \
    OBSERVABILITY_ENABLED="$(env_get OBSERVABILITY_ENABLED)" CF_IPS_FILE="${cf_tmp}" EDGE_TLS_INTERNAL=false \
    "${here}/edge/render-caddy.sh" >"$tmp"; then
    rm -f "$tmp" "${cf_tmp:-/nonexistent}"
    die "sayt faylini yaratib bo'lmadi"
  fi
  rm -f "${cf_tmp:-/nonexistent}"
  if [[ "$out" == "-" ]]; then
    cat "$tmp"
    rm -f "$tmp"
    return 0
  fi
  chmod 0644 "$tmp"
  mv -f "$tmp" "$out"
  log "tayyor: ${out}"
  log "keyingi qadam (Zornavo konteynerlari healthy bo'lgach, sudo huquqli foydalanuvchi):"
  log "  sudo install -m 0644 ${out} /opt/edge/sites/zornavo.caddy && sudo /opt/edge/reload.sh"
}

rollback() {
  local prev
  prev="$(previous_tag)"
  [[ -n "$prev" ]] || die "oldingi versiya yozilmagan"
  render
  log "rollback -> ${prev}"
  local cur
  cur="$(current_tag)"
  keep_pg_tag "$prev"
  { do_up && wait_healthy; } || die "rollback'dan keyin sog'lom emas"
  [[ -n "$cur" ]] && printf '%s\n' "$cur" >"${STATE_DIR}/previous-tag"
  notify "↩️ Qo'lda rollback: ${cur} -> ${prev}"
}

case "$ACTION" in
  deploy) deploy "$TAG_ARG" ;;
  rollback) rollback ;;
  render) render ;;
  up) render; do_up; wait_healthy ;;
  status)
    if [[ ! -f "$ENV_FILE" ]]; then
      log "sirlar ochilmagan (${ENV_FILE} yo'q — reboot'dan keyin?): '$0 ${ENV_NAME} up' yoki 'render'"
      docker ps -a --filter "label=com.docker.compose.project=zornavo" --format 'table {{.Names}}\t{{.Status}}'
      exit 1
    fi
    dc ps; echo "joriy: $(current_tag)  oldingi: $(previous_tag)  edge: $(edge_mode)  preset: $(preset)" ;;
  edge-site) render; edge_site "$TAG_ARG" ;;
  compose)
    [[ -f "$ENV_FILE" ]] || die "sirlar ochilmagan (${ENV_FILE} yo'q): avval '$0 ${ENV_NAME} render'"
    (( $# > 2 )) || die "foydalanish: $0 ${ENV_NAME} compose <docker compose argumentlari>"
    dc "${@:3}" ;;
  *) sed -n '2,22p' "$0"; exit 1 ;;
esac
