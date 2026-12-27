#!/bin/sh
# Yuk sinovi uchun API instansiyalarini production rejimida (node dist/main.js) ishga tushiradi.
#
#   ENV_FILE=/path/api.env INSTANCES=2 BASE_PORT=57461 CPUS="0,1:2,3" sh infra/load/api-cluster.sh start
#   sh infra/load/api-cluster.sh stop
#
# - ENV_FILE: API muhit o'zgaruvchilari (NODE_ENV=production, maxfiy kalitlar, DATABASE_URL → PgBouncer).
# - INSTANCES: replikalar soni (prod: API_REPLICAS=2, har biri cpus: 2.0 — infra/prod/docker-compose.yml).
# - CPUS: har bir instansiya uchun `taskset` CPU ro'yxati, ":" bilan ajratilgan (ixtiyoriy).
# - API_DIST: boshqa build papkasi (masalan "oldin/keyin" taqqoslash uchun dist nusxasi), standart dist.
# - NODE_OPTIONS_EXTRA: masalan `--cpu-prof --cpu-prof-dir=/tmp/prof` (profil olish).
# Loglar va PID'lar: ${RUN_DIR:-/tmp/zornavo-load}. k6 ga BASE_URL sifatida vergul bilan ajratilgan
# ro'yxat beriladi (k6 so'rovlarni instansiyalar orasida aylantiradi — Traefik LB o'rniga).
set -eu
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
RUN_DIR="${RUN_DIR:-/tmp/zornavo-load}"
INSTANCES="${INSTANCES:-1}"
BASE_PORT="${BASE_PORT:-57461}"
CPUS="${CPUS:-}"
mkdir -p "$RUN_DIR"

case "${1:-start}" in
  start)
    : "${ENV_FILE:?ENV_FILE kerak}"
    i=0
    urls=""
    while [ "$i" -lt "$INSTANCES" ]; do
      port=$((BASE_PORT + i))
      cpu=$(printf '%s' "$CPUS" | cut -d: -f$((i + 1)))
      pin=""
      [ -n "$cpu" ] && pin="taskset -c $cpu"
      (
        # ENV_FILE ish vaqtida beriladi (.env yo'li) — shellcheck uni statik kuzata olmaydi.
        set -a
        # shellcheck source=/dev/null
        . "$ENV_FILE"
        set +a
        export API_PORT="$port"
        cd "$ROOT/apps/api"
        # shellcheck disable=SC2086
        exec $pin node ${NODE_OPTIONS_EXTRA:-} "${API_DIST:-dist}/main.js"
      ) > "$RUN_DIR/api-$port.log" 2>&1 &
      echo $! > "$RUN_DIR/api-$port.pid"
      urls="$urls${urls:+,}http://127.0.0.1:$port"
      i=$((i + 1))
    done
    # Tayyor bo'lishini kutish
    for u in $(printf '%s' "$urls" | tr ',' ' '); do
      n=0
      until curl -fsS "$u/health" >/dev/null 2>&1; do
        n=$((n + 1)); [ "$n" -gt 60 ] && { echo "API $u ishga tushmadi (log: $RUN_DIR)" >&2; exit 1; }
        sleep 1
      done
    done
    echo "BASE_URL=$urls"
    ;;
  stop)
    for f in "$RUN_DIR"/api-*.pid; do
      [ -f "$f" ] || continue
      kill -INT "$(cat "$f")" 2>/dev/null || true
      rm -f "$f"
    done
    sleep 2
    ;;
  *)
    echo "foydalanish: $0 start|stop" >&2; exit 1 ;;
esac
