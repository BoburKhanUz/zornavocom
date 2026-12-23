#!/usr/bin/env bash
# Serverdagi deploy skripti (GitHub Actions SSH orqali chaqiradi; qo'lda ham ishlatsa bo'ladi).
#
#   deploy.sh <env> deploy <image-tag>   yangi versiya: pull -> migrate -> up -> health -> (xato bo'lsa rollback)
#   deploy.sh <env> rollback             oldingi muvaffaqiyatli versiyaga qaytish
#   deploy.sh <env> render               faqat sirlarni /run/zornavo/<env>/ ga chiqarish (reboot'dan keyin)
#   deploy.sh <env> up                   joriy versiyani qayta ko'tarish (render + up -d)
#   deploy.sh <env> status               holat
#
# <env>: production | staging.  Rol (ZORNAVO_ROLE): all (standart) | app | db
#
# Joylashuv: /opt/zornavo/infra/{prod,backup,server} (CI rsync qiladi), holat: /opt/zornavo/state/<env>/
# Sirlar: infra/prod/secrets/<env>.env.sops -> /run/zornavo/<env>/ (tmpfs, faqat deploy foydalanuvchisi)
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
ENV_NAME="${1:-}"
ACTION="${2:-}"
TAG_ARG="${3:-}"

case "$ENV_NAME" in production|staging) ;; *) sed -n '2,12p' "$0"; exit 1 ;; esac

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
exec 9>"${STATE_DIR}/deploy.lock"
flock -n 9 || die "boshqa deploy ishlayapti"

compose_files() {
  case "$ROLE" in
    all) printf -- '-f %s ' "${here}/docker-compose.yml" "${here}/compose.db.yml" "${here}/compose.monitoring.yml" ;;
    app) printf -- '-f %s ' "${here}/docker-compose.yml" "${here}/compose.monitoring.yml" ;;
    db)  printf -- '-f %s ' "${here}/compose.db.yml" "${here}/compose.db-host.yml" ;;
    *) die "noma'lum ZORNAVO_ROLE: $ROLE" ;;
  esac
}

dc() {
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
clamav_compose_files() {
  local mode
  mode="$(env_get CLAMAV_MODE)"
  case "${mode:-daemon}" in
    daemon) ;;
    ondemand) [[ "$ROLE" != "db" ]] && files+=(-f "${here}/compose.clamav-ondemand.yml") ;;
    *) die "noma'lum CLAMAV_MODE: ${mode} (daemon | ondemand)" ;;
  esac
  return 0
}

# ondemand'ga o'tilganda avvalgi doimiy `clamav` konteyneri (endi o'chiq profilda) to'xtatiladi — RAM bo'shaydi.
clamav_cleanup() {
  [[ "$(env_get CLAMAV_MODE)" == "ondemand" && "$ROLE" != "db" ]] || return 0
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

render() {
  local enc="${here}/secrets/${ENV_NAME}.env.sops"
  [[ -f "$enc" ]] || die "shifrlangan fayl yo'q: ${enc}"
  [[ -r "$SOPS_AGE_KEY_FILE" ]] || die "age kaliti o'qilmaydi: ${SOPS_AGE_KEY_FILE}"
  install -d -m 0700 "$RUN_DIR"
  install -d -m 0711 "$SECRETS_DIR"
  if [[ "$(stat -f -c %T "$RUN_DIR")" != "tmpfs" ]]; then
    log "OGOHLANTIRISH: ${RUN_DIR} tmpfs emas — sirlar diskka yozilmoqda"
  fi
  "${here}/secrets.sh" decrypt "$ENV_NAME" "$ENV_FILE"
  chmod 0600 "$ENV_FILE"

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
  write_secret telegram_alert_bot_token "$(env_get TELEGRAM_ALERT_BOT_TOKEN)"
  write_secret grafana_admin_password "$(env_get GRAFANA_ADMIN_PASSWORD)"
  # Prometheus -> API /metrics (Bearer). API'ga esa env orqali (METRICS_TOKEN) beriladi.
  local metrics_token
  metrics_token="$(env_get METRICS_TOKEN)"
  [[ ${#metrics_token} -ge 32 ]] || die "METRICS_TOKEN kamida 32 belgi bo'lishi shart (openssl rand -hex 32)"
  write_secret metrics_token "$metrics_token"

  render_traefik
  render_pgbouncer_tls
  check_tls_files
  log "sirlar tayyor: ${RUN_DIR}"
}

render_traefik() {
  local mode dyn="${RUNTIME_DIR}/traefik/dynamic"
  mode="$(env_get TLS_MODE)"
  mode="${mode:-origin}"
  [[ -f "${here}/traefik/modes/${mode}.yml" ]] || die "noma'lum TLS_MODE: ${mode}"
  mkdir -p "$dyn"
  find "$dyn" -maxdepth 1 -name '*.yml' ! -name 'zz-allowlist.yml' -delete
  cp "${here}"/traefik/dynamic/*.yml "$dyn/"
  cp "${here}/traefik/modes/${mode}.yml" "${dyn}/zz-mode.yml"
  # Authenticated Origin Pulls CA (zonaga xos CA tavsiya etiladi — SECURITY.md)
  local ca
  ca="$(aop_ca_file)"
  sed -i "s|/etc/traefik/certs/origin-pull-ca.pem|/etc/traefik/certs/${ca}|" "${dyn}/tls.yml"
  render_allowlist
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
  if [[ "$(env_get PGBOUNCER_CLIENT_TLS)" == "true" ]]; then
    [[ "$ROLE" == "app" ]] || [[ -s "${certs}/server.crt" && -s "${certs}/server.key" ]] \
      || die "PGBOUNCER_CLIENT_TLS=true, lekin ${certs}/server.crt yoki server.key yo'q"
    cat >"${out}/.tls.tmp" <<'INI'
; deploy.sh yaratadi (PGBOUNCER_CLIENT_TLS=true). Qo'lda o'zgartirmang.
[pgbouncer]
client_tls_sslmode = require
client_tls_cert_file = /etc/pgbouncer/certs/server.crt
client_tls_key_file = /etc/pgbouncer/certs/server.key
client_tls_protocols = tlsv1.2,tlsv1.3
INI
  else
    cat >"${out}/.tls.tmp" <<'INI'
; deploy.sh yaratadi. PgBouncer client TLS o'chiq (bitta server: trafik faqat ichki docker tarmog'ida).
[pgbouncer]
client_tls_sslmode = disable
INI
  fi
  mv -f "${out}/.tls.tmp" "${out}/pgbouncer-tls.ini"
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

set_tag() {
  local tag="$1"
  [[ "$tag" =~ ^[A-Za-z0-9._-]{1,128}$ ]] || die "noto'g'ri image tag: ${tag}"
  printf 'IMAGE_TAG=%s\n' "$tag" >"${TAG_FILE}.tmp"
  mv -f "${TAG_FILE}.tmp" "$TAG_FILE"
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
  dc --profile migrate run --rm --no-deps -T \
    -e MIGRATE_DATABASE_URL="$url" -e DATABASE_URL="$url" -e npm_config_cache=/tmp/.npm \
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

do_up() {
  if [[ "$ROLE" == "all" || "$ROLE" == "db" ]]; then
    # DB qatlami avval (postgres -> pgbouncer), keyin ilovalar
    dc up -d --remove-orphans postgres pgbouncer
  fi
  dc up -d --remove-orphans
  clamav_cleanup
}

deploy() {
  local new_tag="$1" old_tag
  [[ -n "$new_tag" ]] || die "image tag kerak"
  render
  old_tag="$(current_tag)"
  log "deploy: ${old_tag:-<none>} -> ${new_tag}"
  set_tag "$new_tag"

  if ! dc pull --quiet || { [[ "$ROLE" != "db" ]] && ! dc --profile migrate pull --quiet migrate; }; then
    log "pull muvaffaqiyatsiz — eski versiya qoladi"
    [[ -n "$old_tag" ]] && set_tag "$old_tag"
    notify "❌ Deploy ${new_tag}: image pull xato, eski versiya (${old_tag}) qoldi"
    exit 1
  fi

  if [[ "$ROLE" != "app" ]]; then
    dc up -d postgres pgbouncer
  fi
  if ! migrate; then
    [[ -n "$old_tag" ]] && set_tag "$old_tag"
    notify "❌ Deploy ${new_tag}: migratsiya xato, eski versiya (${old_tag}) qoldi. Baza holatini tekshiring!"
    die "migratsiya xato"
  fi

  do_up
  if wait_healthy; then
    [[ -n "$old_tag" && "$old_tag" != "$new_tag" ]] && printf '%s\n' "$old_tag" >"${STATE_DIR}/previous-tag"
    printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$new_tag" >>"${STATE_DIR}/history.log"
    docker image prune -af --filter "until=336h" >/dev/null 2>&1 || true
    log "muvaffaqiyatli: ${new_tag}"
    notify "✅ Deploy muvaffaqiyatli: ${new_tag}"
    return 0
  fi

  log "health check muvaffaqiyatsiz — rollback: ${old_tag:-<none>}"
  dc ps >&2 || true
  dc logs --tail 80 api >&2 || true
  if [[ -n "$old_tag" ]]; then
    set_tag "$old_tag"
    do_up
    wait_healthy || log "rollback'dan keyin ham sog'lom emas!"
    notify "⚠️ Deploy ${new_tag} health check'dan o'tmadi — ${old_tag} ga qaytarildi. Eslatma: migratsiyalar qaytarilmaydi (expand/contract)."
  else
    notify "❌ Deploy ${new_tag} health check'dan o'tmadi; qaytariladigan oldingi versiya yo'q."
  fi
  exit 1
}

rollback() {
  local prev
  prev="$(previous_tag)"
  [[ -n "$prev" ]] || die "oldingi versiya yozilmagan"
  render
  log "rollback -> ${prev}"
  local cur
  cur="$(current_tag)"
  set_tag "$prev"
  do_up
  wait_healthy || die "rollback'dan keyin sog'lom emas"
  [[ -n "$cur" ]] && printf '%s\n' "$cur" >"${STATE_DIR}/previous-tag"
  notify "↩️ Qo'lda rollback: ${cur} -> ${prev}"
}

case "$ACTION" in
  deploy) deploy "$TAG_ARG" ;;
  rollback) rollback ;;
  render) render ;;
  up) render; do_up; wait_healthy ;;
  status) dc ps; echo "joriy: $(current_tag)  oldingi: $(previous_tag)" ;;
  *) sed -n '2,12p' "$0"; exit 1 ;;
esac
