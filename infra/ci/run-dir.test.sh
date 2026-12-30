#!/usr/bin/env bash
# deploy.sh reclaim_run_dir: reboot'dan keyin Docker qoldirgan root egaligidagi bo'sh papkalar render'ni to'xtatmaydi.
# root kerak (begona egali papka yaratish uchun); sudo bo'lsa o'zi so'raydi.
set -euo pipefail
[[ $EUID -eq 0 ]] || exec sudo "$0" "$@"

script="$(cd "$(dirname "$0")/../.." && pwd)/infra/prod/deploy.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
chmod 0755 "$work"
{
  echo 'set -euo pipefail; RUN_DIR="$1/run/production"; SECRETS_DIR="$RUN_DIR/secrets"'
  echo 'log() { echo "$*" >&2; }; die() { log "XATO: $*"; exit 1; }'
  sed -n '/^reclaim_run_dir() {/,/^}/p' "$script"
  echo 'reclaim_run_dir; install -d -m 0700 "$RUN_DIR"; install -d -m 0711 "$SECRETS_DIR"; echo x >"$SECRETS_DIR/pgbouncer_userlist"; test -f "$SECRETS_DIR/pgbouncer_userlist"'
} >"$work/case.sh"
grep -q '^reclaim_run_dir() {' "$work/case.sh" || { echo "funksiya topilmadi" >&2; exit 1; }

run() { setpriv --reuid 65534 --regid 65534 --clear-groups bash "$work/case.sh" "$work"; }
fresh() { rm -rf "$work/run"; install -d -o 65534 -g 65534 -m 0700 "$work/run"; }
fail() { echo "XATO: $1" >&2; exit 1; }

fresh; run || fail "toza server"
run || fail "takroriy render"
[[ "$(find "$work/run" -mindepth 1 -maxdepth 1 | wc -l)" == 1 ]] || fail "takroriy render ortiqcha papka qoldirdi"

fresh; mkdir -p "$work/run/production/secrets/pgbouncer_userlist"
run || fail "Docker qoldirgan bo'sh papkalar"

fresh; mkdir -p "$work/run/production/secrets/pgbouncer_userlist"; echo y >"$work/run/production/keep"
if run 2>/dev/null; then fail "fayli bor begona papka surilmasligi kerak"; fi
[[ -f "$work/run/production/keep" ]] || fail "fayl yo'qoldi"
echo "OK: run-dir"
