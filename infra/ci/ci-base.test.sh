#!/usr/bin/env bash
# infra/ci/ci-base.sh uchun test: vaqtinchalik repo'da (CI: "Infra tekshiruvlari").
set -euo pipefail
sh="$(cd "$(dirname "$0")" && pwd)/ci-base.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q -b main
c() { git -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -q --allow-empty -m "$1" && git rev-parse HEAD; }
m1="$(c m1)"
git checkout -q -b pr
a="$(c a)" b="$(c b)" d="$(c d)"
git checkout -q main && m2="$(c m2)"
fail=0
check() { # <nom> <kutilgan> <main> <head> <yashil>...
  local name="$1" want="$2" main="$3" head="$4" got
  shift 4
  got="$(printf '%s\n' "$@" | "$sh" "$main" "$head")"
  [[ "$got" == "$want" ]] || { echo "XATO: $name: kutilgan [$want], natija [$got]" >&2; fail=1; }
}
check 'oxirgi yashil' "$b" "$m1" "$d" "$b" "$a"
check 'yashil yoq' '' "$m1" "$d" ''
check 'main oldinga ketgan' '' "$m2" "$d" "$b" "$a"
check 'ajdod emas' "$a" "$m1" "$b" "$d" "$a"
check 'uchning ozi hisobga olinmaydi' "$a" "$m1" "$b" "$b" "$a"
check 'notanish commit' '' "$m1" "$d" 0123456789012345678901234567890123456789 '--help'
[[ "$fail" == 0 ]] && echo "ci-base: OK"
exit "$fail"
