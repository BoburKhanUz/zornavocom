#!/usr/bin/env bash
# PR'da nimadan beri tekshirish kerak: shu PR'da `CI` to'liq yashil bo'lgan oxirgi commit. Topilmasa — bo'sh (butun PR farqi).
#
#   infra/ci/ci-base.sh <main uchi> <PR uchi> < yashil-commitlar    (har qatorda bitta SHA, yangisi birinchi)
#
# Yashil commit faqat ikki shartda ishlatiladi: u PR uchining ajdodi (tarix qayta yozilmagan) va main'ning hozirgi
# tarkibi uning ichida (aks holda main'dagi yangi o'zgarishlar bilan birga hech qachon tekshirilmagan bo'lardi).
# main'dagi bo'sh farqli birlashtirish commit'i ("Merge pull request") tarkibni o'zgartirmaydi — u to'siq emas.
set -euo pipefail
main="$1" head="$2"
while IFS= read -r sha; do
  [[ "$sha" =~ ^[0-9a-f]{40}$ && "$sha" != "$head" ]] || continue
  git cat-file -e "${sha}^{commit}" 2>/dev/null || continue
  git merge-base --is-ancestor "$sha" "$head" || continue
  fork="$(git merge-base "$main" "$sha")" || continue
  [[ "$(git rev-parse "$fork^{tree}")" == "$(git rev-parse "$main^{tree}")" ]] || continue
  echo "$sha"
  exit 0
done
