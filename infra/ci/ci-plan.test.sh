#!/usr/bin/env bash
# infra/ci/ci-plan.sh qoidalari uchun test (CI: "Infra tekshiruvlari").
set -euo pipefail
cd "$(dirname "$0")"
fail=0
check() { # <kutilgan: full guruhlar...> <fayl>...
  local got want="$1"
  shift
  got="$(printf '%s\n' "$@" | ./ci-plan.sh | tr -d '\n' | sed -E 's/^full=([a-z]+)tests=/\1 /' | {
    read -r full json
    echo "$full $(grep -oE '"group":"[a-z0-9-]+"' <<<"$json" | cut -d'"' -f4 | uniq | tr '\n' ' ' | sed 's/ $//')"
  })"
  if [[ "$got" != "$want" ]]; then
    printf 'XATO: %s\n  kutilgan: [%s]\n  natija:   [%s]\n' "$*" "$want" "$got" >&2
    fail=1
  fi
}
all='true api api-e2e worker worker-integration web panels mobile packages'
check 'false web packages' apps/web/src/middleware.ts
check 'false api web packages' apps/web/src/lib/app-links.ts
check 'false api api-e2e worker worker-integration web packages' apps/api/src/main.ts
check 'false worker worker-integration web mobile packages' apps/worker/src/main.ts
check 'false panels packages' apps/admin/src/a.ts packages/panel-ui/src/b.tsx
check 'false mobile packages' apps/mobile/App.tsx docs/mobile-qa/x.md
check 'false api api-e2e' docs/legal/uz/terms.md
check 'false ' docs/SPEC.md README.md infra/prod/deploy.sh .github/workflows/deploy.yml promo/a.mp4
check "$all" packages/shared/src/index.ts
check "$all" pnpm-lock.yaml
check "$all" docs/SPEC.md yangi-papka/x.ts
check "$all" .github/workflows/ci.yml
shards="$(./ci-plan.sh --full </dev/null | grep -o '"shard":"[0-9]/[0-9]"' | sort -u | wc -l)"
[[ "$shards" == 3 ]] || { echo "XATO: e2e bo'laklari: $shards" >&2; fail=1; }
[[ "$fail" == 0 ]] && echo "ci-plan: OK"
exit "$fail"
