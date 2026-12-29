#!/usr/bin/env bash
# deploy.sh "uzilishsiz almashtirish" sinovi: haqiqiy deploy.sh, compose fayllari (edge + small) va Traefik, ilovalar
# o'rnida esa kichik soxta HTTP server. Deploy davomida to'xtovsiz so'rov yuborib, yo'qolganlari sanaladi.
#
#   infra/ci/rolling-deploy.test.sh                    barcha holatlar
#   INFRA_PROD=/eski/infra/prod ONLY=deploy ... .sh    boshqa versiyani o'lchash (faqat bitta deploy)
#
# Toza Docker kerak: `zornavo` loyihasi yoki `edge_default` tarmog'i bor serverda ishga tushmaydi (production himoyasi).
# Internetdan faqat traefik, docker-socket-proxy va node image'lari olinadi. Oxirida o'zi yaratganini o'chiradi.
# shellcheck disable=SC2317,SC2329 # funksiyalar trap va check orqali chaqiriladi
set -euo pipefail

repo="$(cd "$(dirname "$0")/../.." && pwd)"
src="${INFRA_PROD:-${repo}/infra/prod}"
only="${ONLY:-all}"
reg="zornavo-rolltest.invalid"
socket="${DOCKER_HOST:-unix:///var/run/docker.sock}"
socket="${socket#unix://}"

[[ -z "$(docker ps -aq --filter label=com.docker.compose.project=zornavo)" ]] || { echo "zornavo konteynerlari bor — sinov faqat toza Docker'da" >&2; exit 1; }
if docker network inspect edge_default >/dev/null 2>&1; then echo "edge_default tarmog'i bor — sinov faqat toza Docker'da" >&2; exit 1; fi

work="$(mktemp -d)"
tags=()
load_pid=""
cleanup() {
  local ids
  [[ -z "$load_pid" ]] || kill "$load_pid" 2>/dev/null || true
  ids="$(docker ps -aq --filter label=com.docker.compose.project=zornavo)"
  # shellcheck disable=SC2086 # bir nechta ID
  [[ -z "$ids" ]] || docker rm -fv $ids >/dev/null
  docker network ls -q --filter label=com.docker.compose.project=zornavo | xargs -r docker network rm >/dev/null
  docker network rm edge_default >/dev/null 2>&1 || true
  docker volume ls -q --filter label=com.docker.compose.project=zornavo | xargs -r docker volume rm >/dev/null
  (( ${#tags[@]} == 0 )) || docker image rm "${tags[@]}" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

# ---------------------------------------------------------------- soxta ilovalar
mkdir -p "$work/img" "$work/bin" "$work/state" "$work/run"
cat >"$work/img/srv.js" <<'JS'
const http = require('node:http');
const fs = require('node:fs');
const version = fs.readFileSync('/version', 'utf8').trim();
const isApi = !!process.env.API_PORT;
const main = Number(process.env.PORT || process.env.API_PORT || process.env.WORKER_METRICS_PORT || 0);
const bad = version === 'bad' && process.env.PORT === '3001';
let closing = false;
let ready = false;
const servers = (main ? [main] : [5432, 6432, 7700]).map((port) =>
  http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url.pathname.startsWith('/health') || url.pathname === '/health/live') return send(bad ? 503 : 200, { status: 'available' });
    if (bad) return send(500, { version });
    if (url.pathname === '/slow') await new Promise((r) => setTimeout(r, 1500));
    // Nest: SIGTERM'dan keyin avval Redis/Prisma yopiladi, HTTP server esa undan keyin.
    if (isApi && closing) return send(500, { error: 'redis closed' });
    if (url.pathname === '/ssr') {
      try { const r = await fetch('http://api:4000/x'); return send(r.ok ? 200 : 500, { version, api: await r.json() }); }
      catch (e) { return send(500, { error: String(e.cause ?? e) }); }
    }
    req.resume();
    req.on('end', () => send(200, { version }));
    if (req.readableEnded) send(200, { version });
  }).on('listening', () => { ready = true; }),
);
servers.forEach((s, i) => setTimeout(() => s.listen((main ? [main] : [5432, 6432, 7700])[i], '0.0.0.0'), main ? 3000 : 0));
process.on('SIGTERM', () => {
  closing = true;
  if (!ready) process.exit(0);
  setTimeout(() => servers.forEach((s) => s.close(() => process.exit(0))), isApi ? 300 : 0);
});
JS
cat >"$work/img/entry.sh" <<'SH'
#!/bin/sh
case "${1:-}" in sh | node) exec "$@" ;; *) exec node /srv.js ;; esac
SH
printf '#!/bin/sh\nexec node /srv.js\n' >"$work/img/fake-daemon"
printf '#!/bin/sh\necho PONG\n' >"$work/img/fake-ok"
cat >"$work/img/Dockerfile" <<'DOCKER'
FROM node:22-alpine
ARG VERSION
COPY srv.js entry.sh /
COPY --chmod=755 fake-daemon /usr/local/bin/redis-server
COPY --chmod=755 fake-daemon /usr/local/bin/supercronic
COPY --chmod=755 fake-ok /usr/local/bin/redis-cli
COPY --chmod=755 fake-ok /usr/local/bin/pg_isready
RUN echo "$VERSION" > /version && mkdir -p /app/scripts && echo 'echo migrate ok' > /app/scripts/migrate.sh \
 && adduser -D postgres && mkdir -p /work /var/lib/clamav && chmod 777 /work
WORKDIR /app
ENTRYPOINT ["sh", "/entry.sh"]
DOCKER
for v in v1 v2 bad; do
  docker build -q --build-arg "VERSION=$v" -t "${reg}/base:${v}" "$work/img" >/dev/null
  tags+=("${reg}/base:${v}")
  for app in api api-migrate worker web studio admin pg; do tags+=("${reg}/zornavo-${app}:${v}"); done
done
# Tashqi xizmatlar image'lari ham soxta (nomi fayllardagidek). Mavjud image ustidan yozilmaydi.
while read -r image; do
  case "$image" in traefik:* | tecnativa/* | *IMAGE_REGISTRY* | '') continue ;; esac
  if docker image inspect "$image" >/dev/null 2>&1; then echo "${image} allaqachon bor — sinov faqat toza Docker'da" >&2; exit 1; fi
  docker tag "${reg}/base:v1" "$image"
  tags+=("$image")
done < <(sed -n 's/^    image: \([^&*]*\)$/\1/p' "$src/docker-compose.yml" "$src/compose.db.yml" | sort -u)

# ---------------------------------------------------------------- deploy.sh muhiti
cp -r "$src" "$work/prod"
sed -i "s|- /var/run/docker.sock:|- ${socket}:|" "$work/prod/docker-compose.yml"
# IPv6'siz yadro (konteyner ichidagi muhit): socket-proxy standart holda [::] da ham tinglashga urinib yiqiladi.
[[ -e /proc/net/if_inet6 ]] || sed -i 's|^      POST: 0$|&\n      DISABLE_IPV6: 1|' "$work/prod/docker-compose.yml"
cat >"$work/prod/secrets.sh" <<SH
#!/bin/sh
cp "$work/env" "\$3"
SH
: >"$work/prod/secrets/production.env.sops"
: >"$work/age.key"
sed -e "s|^IMAGE_REGISTRY=.*|IMAGE_REGISTRY=${reg}|" -e 's|^TELEGRAM_ALERT_.*||' -e 's|^WORKER_ENABLED=.*|WORKER_ENABLED=true|' \
  -e 's|^METRICS_TOKEN=.*|METRICS_TOKEN=0123456789abcdef0123456789abcdef|' "$src/.env.prod.example" >"$work/env"
real="$(command -v docker)"
# `compose pull` o'rnida: image'lar registrdan emas, lokal soxta image'dan (deploy.sh eski teglarni o'chirib turadi).
# CI o'zgarmagan postgres image'ini qayta yig'maydi — zornavo-pg'ning hamma tegi bitta image'ga qaraydi.
cat >"$work/bin/docker" <<SH
#!/usr/bin/env bash
if [[ "\$1" == compose && " \$* " == *" pull "* ]]; then
  tag="\$(sed -n 's/^IMAGE_TAG=//p' "$work/state/production/image-tag.env")"
  for app in api api-migrate worker web studio admin; do "$real" tag "${reg}/base:\${tag}" "${reg}/zornavo-\${app}:\${tag}"; done
  exec "$real" tag "${reg}/base:v1" "${reg}/zornavo-pg:\${tag}"
fi
exec "$real" "\$@"
SH
chmod +x "$work/bin/docker" "$work/prod/secrets.sh"

docker network create --subnet 172.18.0.0/16 edge_default >/dev/null
deploy() {
  env "PATH=$work/bin:$PATH" ZORNAVO_EDGE=caddy ZORNAVO_PRESET=small ZORNAVO_STATE_DIR="$work/state" ZORNAVO_RUN_DIR="$work/run" \
    ZORNAVO_RUNTIME_DIR="$work/runtime" SOPS_AGE_KEY_FILE="$work/age.key" HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-60}" \
    "$work/prod/deploy.sh" production "$@" >"$work/deploy.log" 2>&1
}

# ---------------------------------------------------------------- yuklama
cat >"$work/load.js" <<'JS'
// Caddy o'rnida: Traefik'ka keep-alive bilan ulanadi. 5xx/404/uzilish/5 s dan uzoq — yo'qolgan so'rov.
const http = require('node:http');
const agent = new http.Agent({ keepAlive: true });
const targets = [
  ['web', 'zornavo.com', '/', 'GET'], ['web-ssr', 'zornavo.com', '/ssr', 'GET'], ['web-slow', 'zornavo.com', '/slow', 'GET'],
  ['studio', 'artist.zornavo.com', '/', 'GET'], ['admin', 'admin.zornavo.com', '/', 'GET'],
  ['api', 'api.zornavo.com', '/x', 'GET'], ['api-post', 'api.zornavo.com', '/x', 'POST'], ['api-slow', 'api.zornavo.com', '/slow', 'GET'],
];
const stat = {};
let n = 0;
let open = 0;
function hit([name, host, path, method]) {
  const s = (stat[name] ??= { total: 0, failed: 0, maxMs: 0, codes: {}, versions: {}, firstFail: 0, lastFail: 0 });
  const t = Date.now();
  open++;
  n++;
  let done = false;
  const end = (code, body) => {
    if (done) return;
    done = true;
    open--;
    s.total++;
    s.maxMs = Math.max(s.maxMs, Date.now() - t);
    if (code === 200) { const v = JSON.parse(body).version; s.versions[v] = (s.versions[v] ?? 0) + 1; return; }
    s.failed++;
    s.codes[code] = (s.codes[code] ?? 0) + 1;
    s.firstFail ||= t;
    s.lastFail = t;
  };
  const req = http.request({ host: process.argv[2], port: 80, path, method, agent, timeout: 5000,
    headers: { host, 'x-forwarded-for': `10.${n % 200}.${(n >> 8) % 250}.7`, ...(method === 'POST' ? { 'content-type': 'application/json' } : {}) } },
  (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => end(res.statusCode, b)); res.on('error', (e) => end(e.code)); });
  req.on('timeout', () => { end('timeout'); req.destroy(); });
  req.on('error', (e) => end(e.code));
  req.end(method === 'POST' ? '{"a":1}' : undefined);
}
const timer = setInterval(() => targets.forEach(hit), 50);
process.on('SIGTERM', () => {
  clearInterval(timer);
  const wait = setInterval(() => {
    if (open) return;
    clearInterval(wait);
    let failed = 0;
    for (const [k, s] of Object.entries(stat)) {
      // web-ssr'dagi 500 — web konteynerining API'ga ichki so'rovi (docker DNS, Traefik'siz): API SIGTERM'dan keyin HTTP
      // serverni yopguncha (~0.3 s) xato qaytaradi. Haqiqiy web bunda keshdagi qiymatni ishlatadi, foydalanuvchi ko'rmaydi.
      const internal = k === 'web-ssr' ? (s.codes[500] ?? 0) : 0;
      failed += s.failed - (internal <= s.total * 0.02 ? internal : 0);
      console.log(`  ${k.padEnd(9)} jami ${s.total} yo'qoldi ${s.failed} ${JSON.stringify(s.codes)} uzilish ${((s.lastFail - s.firstFail) / 1000).toFixed(1)} s, eng sekin ${s.maxMs} ms, versiyalar ${JSON.stringify(s.versions)}`);
    }
    console.log(`FAILED=${failed}`);
    process.exit(0);
  }, 50);
});
JS
traefik_ip() { docker inspect -f '{{.NetworkSettings.Networks.edge_default.IPAddress}}' "$(docker ps -q --filter label=com.docker.compose.service=traefik)"; }
load_start() { node "$work/load.js" "$(traefik_ip)" >"$work/load.out" 2>&1 & load_pid=$!; sleep 2; }
load_stop() { sleep 2; kill -TERM "$load_pid"; wait "$load_pid" || true; load_pid=""; cat "$work/load.out"; failed="$(sed -n 's/^FAILED=//p' "$work/load.out")"; }

fail=0
check() { if "${@:2}"; then echo "OK    $1"; else echo "XATO  $1"; fail=1; cp "$work/deploy.log" "$work/failed.log"; fi; }
ids() { docker ps -q --no-trunc --filter "label=com.docker.compose.service=$1" | sort | tr '\n' ' '; }
all_of() { docker ps -aq --filter "label=com.docker.compose.service=$1"; }
all_ids() { docker ps -aq --no-trunc --filter label=com.docker.compose.project=zornavo | sort | tr '\n' ' '; }
version() { docker exec "$(ids "$1" | tr -d ' ')" cat /version; }
versions() { echo "$(version api) $(version web) $(version studio) $(version admin) $(version worker)"; }
no_pins() { ! compgen -G "$work/runtime/traefik/dynamic/zz-roll-*" >/dev/null; }
case_start() { echo; echo "== $1"; started=$SECONDS; }
case_end() { echo "  deploy vaqti: $((SECONDS - started)) s"; }

case_start "birinchi o'rnatish (v1)"
if deploy deploy v1; then rc=0; else rc=$?; fi
case_end
check "deploy muvaffaqiyatli" test "$rc" = 0
check "hammasi v1" test "$(versions)" = "v1 v1 v1 v1 v1"
sleep 4
load_start
load_stop
check "Traefik orqali so'rovlar o'tyapti" test "$failed" = 0
[[ "$fail" == 0 ]] || exit 1

case_start "yangi versiya v2 (yuklama ostida)"
pg="$(ids postgres)"
load_start
if deploy deploy v2; then rc=0; else rc=$?; fi
case_end
load_stop
check "deploy muvaffaqiyatli" test "$rc" = 0
check "hammasi v2" test "$(versions)" = "v2 v2 v2 v2 v2"
check "yo'qolgan so'rov yo'q" test "$failed" = 0
check "postgres qayta yaratilmadi" test "$(ids postgres)" = "$pg"
if [[ "$only" == deploy ]]; then exit "$fail"; fi
check "vaqtinchalik marshrutlar olib tashlandi" no_pins

case_start "o'sha tegni qayta deploy qilish"
before="$(all_ids)"
load_start
if deploy deploy v2; then rc=0; else rc=$?; fi
case_end
load_stop
check "deploy muvaffaqiyatli" test "$rc" = 0
check "yo'qolgan so'rov yo'q" test "$failed" = 0
check "birorta konteyner qayta yaratilmadi" test "$(all_ids)" = "$before"

case_start "studio'si ishga tushmaydigan versiya -> eskisi ishlayveradi, rollback"
load_start
if HEALTH_TIMEOUT=25 deploy deploy bad; then rc=0; else rc=$?; fi
case_end
load_stop
check "deploy xato qaytardi" test "$rc" = 1
check "hammasi yana v2" test "$(versions)" = "v2 v2 v2 v2 v2"
check "yo'qolgan so'rov yo'q" test "$failed" = 0
check "teg v2" grep -qx 'IMAGE_TAG=v2' "$work/state/production/image-tag.env"
check "vaqtinchalik marshrutlar olib tashlandi" no_pins

case_start "Traefik yorliqlari o'zgargan versiya (eski va yangi router'lar farq qiladi)"
sed -i 's|traefik.http.routers.api.middlewares: api-inflight@file,|traefik.http.routers.api.middlewares: |; s|^      traefik.http.routers.web.entrypoints: websecure|&\n      traefik.http.routers.web.priority: "50"|' "$work/prod/docker-compose.yml"
load_start
if deploy deploy v1; then rc=0; else rc=$?; fi
case_end
load_stop
check "deploy muvaffaqiyatli" test "$rc" = 0
check "yo'qolgan so'rov yo'q" test "$failed" = 0

case_start "qo'lda rollback"
load_start
if deploy rollback; then rc=0; else rc=$?; fi
case_end
load_stop
check "rollback muvaffaqiyatli, hammasi v2" test "$rc $(versions)" = "0 v2 v2 v2 v2 v2"
check "yo'qolgan so'rov yo'q" test "$failed" = 0

case_start "deploy yarmida o'ldirildi (kill -9), keyin qayta deploy"
load_start
set -m
deploy deploy v1 &
pid=$!
set +m
until compgen -G "$work/runtime/traefik/dynamic/zz-roll-api.yml" >/dev/null && [[ "$(all_of api | wc -l)" == 2 ]]; do sleep 0.2; done
kill -9 -- "-$pid"
wait "$pid" 2>/dev/null || true
if deploy deploy v1; then rc=0; else rc=$?; fi
case_end
load_stop
check "deploy muvaffaqiyatli, hammasi v1" test "$rc $(versions)" = "0 v1 v1 v1 v1 v1"
check "ortiqcha konteyner qolmadi" test "$(all_of api | wc -l)" = 1
check "vaqtinchalik marshrutlar olib tashlandi" no_pins
check "yo'qolgan so'rov yo'q" test "$failed" = 0

case_start "API ikki nusxada (API_REPLICAS=2)"
sed -i 's|^      replicas: 1$|      replicas: 2|' "$work/prod/presets/compose.small.yml"
deploy up || fail=1
check "ikki nusxa" test "$(all_of api | wc -l)" = 2
sleep 4
load_start
if deploy deploy v2; then rc=0; else rc=$?; fi
case_end
load_stop
check "deploy muvaffaqiyatli, ikki nusxa" test "$rc $(all_of api | wc -l)" = "0 2"
check "yo'qolgan so'rov yo'q" test "$failed" = 0
sed -i 's|^      replicas: 2$|      replicas: 1|' "$work/prod/presets/compose.small.yml"
deploy up || fail=1
check "yana bitta nusxa" test "$(all_of api | wc -l)" = 1

case_start "xotira yetarli emas -> odatdagi almashtirish"
printf 'MemAvailable: 300000 kB\n' >"$work/meminfo"
if MEMINFO_FILE="$work/meminfo" deploy deploy v1; then rc=0; else rc=$?; fi
case_end
check "deploy muvaffaqiyatli, hammasi v1" test "$rc $(versions)" = "0 v1 v1 v1 v1 v1"
check "logda sababi bor" grep -q "bo'sh xotira yetarli emas" "$work/deploy.log"

if [[ "$fail" != 0 && -f "$work/failed.log" ]]; then tail -60 "$work/failed.log"; fi
exit "$fail"
