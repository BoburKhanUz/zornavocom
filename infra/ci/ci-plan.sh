#!/usr/bin/env bash
# CI rejasi: o'zgargan fayllar ro'yxatidan (stdin, har qatorda bitta yo'l) qaysi test guruhlari kerakligini aniqlaydi.
#
#   git diff --name-only HEAD^1 HEAD | infra/ci/ci-plan.sh        -> full=false / tests=[{...}]
#   infra/ci/ci-plan.sh --full </dev/null                         -> hammasi (main'ga push, tungi tekshiruv)
#
# Qoida: noma'lum fayl -> HAMMASI. Yangi papka qo'shilsa, bu yerga yozilmaguncha to'liq tekshiriladi.
# Ilovalararo bog'liqliklar (import va boshqa ilova manbasini o'qiydigan testlar) quyida izohlangan;
# yangisi qo'shilsa shu yerga ham yozing — unutilsa, main'dagi va tungi to'liq tekshiruv ushlaydi.
set -euo pipefail

ALL=(api api-e2e worker worker-integration web panels mobile packages)
E2E_SHARDS=3

declare -A need=()
full=false
add() { for g in "$@"; do need[$g]=1; done; }

if [[ "${1:-}" == "--full" ]]; then
  full=true
else
  while IFS= read -r f; do
    [[ -n "$f" ]] || continue
    case "$f" in
      # API: worker uni import qiladi; web testlari (notifications) manbasini o'qiydi
      apps/api/*) add api api-e2e worker worker-integration web packages ;;
      # Worker: bildirishnoma shablonlarini web va mobil testlari o'qiydi
      apps/worker/*) add worker worker-integration web mobile packages ;;
      # apps/api/src/config/prod-compose.spec.ts o'qiydi
      apps/web/src/lib/app-links.ts) add web api packages ;;
      apps/web/*) add web packages ;;
      apps/studio/* | apps/admin/* | packages/panel-ui/*) add panels packages ;;
      apps/mobile/*) add mobile packages ;;
      packages/i18n-tools/*) add packages ;;
      docs/legal/*) add api api-e2e ;;
      infra/prod/docker-compose.yml) add api ;;
      infra/ci/* | .github/workflows/ci.yml) full=true ;;
      # Ilova testlariga ta'siri yo'q ("Infra tekshiruvlari" va image'lar alohida, har safar ishlaydi)
      infra/* | .github/* | docs/* | promo/* | design/* | .claude/* | CLAUDE.md | README.md) ;;
      *) full=true ;; # packages/shared, packages/brand, scripts, patches, lockfile, turbo.json, ...
    esac
  done
fi
if [[ "$full" == true ]]; then add "${ALL[@]}"; fi

rows=()
row() { rows+=("$(printf '{"name":"%s","group":"%s","shard":"%s"}' "$1" "$2" "$3")"); }
for g in "${ALL[@]}"; do
  [[ -n "${need[$g]:-}" ]] || continue
  if [[ "$g" == api-e2e ]]; then
    for ((i = 1; i <= E2E_SHARDS; i++)); do row "$g $i/$E2E_SHARDS" "$g" "$i/$E2E_SHARDS"; done
  else
    row "$g" "$g" ""
  fi
done

echo "full=$full"
(IFS=,; echo "tests=[${rows[*]:-}]")
