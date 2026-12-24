#!/bin/sh
# gosu o'rnini bosuvchi (zornavo-pg image'ida /usr/local/bin/gosu sifatida o'rnatiladi).
# Rasmiy postgres image'idagi gosu binari eski Go stdlib bilan yig'ilgan (Trivy: CRITICAL, masalan CVE-2025-68121).
# Postgres entrypoint'i undan faqat `exec gosu postgres "$BASH_SOURCE" "$@"` ko'rinishida foydalanadi — bu ishni
# util-linux `setpriv` (Debian'da doim bor) bajaradi: fork/TTY yo'q, PID va signallar o'zgarmaydi (gosu kabi).
# Foydalanish: gosu USER[:GROUP] COMMAND [ARGS...]
set -eu

if [ "$#" -lt 2 ]; then
  echo "Usage: gosu user-spec command [args]" >&2
  exit 1
fi

spec="$1"
shift
user="${spec%%:*}"
# gosu kabi: guruh aniq berilsa — faqat shu guruh; aks holda foydalanuvchining asosiy + qo'shimcha guruhlari.
if [ "$spec" != "$user" ] && [ -n "${spec#*:}" ]; then
  group="${spec#*:}"
  groups_opt="--clear-groups"
else
  group="$(id -g "$user")"
  groups_opt="--init-groups"
fi

HOME="$(getent passwd "$user" | cut -d: -f6)"
export HOME="${HOME:-/}"

exec setpriv --reuid="$user" --regid="$group" "$groups_opt" -- "$@"
