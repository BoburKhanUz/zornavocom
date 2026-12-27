#!/usr/bin/env bash
# Image tarkibini belgilovchi teg: `src-<hash>`. Kirish fayllari o'zgarmagan bo'lsa teg ham o'zgarmaydi — shunda
# CI (PR branch'ida) yig'ib tekshirgan image merge'dan keyin qayta yig'ilmaydi (deploy.yml: "Tayyor image").
#
#   infra/ci/image-src-tag.sh <Dockerfile> <kontekst> <nom>      -> src-0123456789abcdef0123456789abcdef
#
# Hash'ga kiradi: konteksdagi fayllar (git tree), Dockerfile, build argumentlari (BUILD_* muhit o'zgaruvchilari) va
# ISO hafta raqami (kod o'zgarmasa ham image haftada kamida bir marta yangi teg oladi).
# Fayllar ro'yxati yagona joyda — `<Dockerfile>.dockerignore` dagi `!yo'l` qatorlarida; u `**` bilan boshlanishi
# (ruxsat ro'yxati) SHART: aks holda image'ga hash bilmaydigan fayl tushib, eski image qayta ishlatilishi mumkin.
set -euo pipefail

dockerfile="${1:?Dockerfile yoli kerak}"
context="${2:?kontekst kerak}"
name="${3:?image nomi kerak}"

cd "$(git rev-parse --show-toplevel)"
paths=("$dockerfile")
ignore="${dockerfile}.dockerignore"

if [[ -f "$ignore" ]]; then
  first="$(grep -vE '^[[:space:]]*(#|$)' "$ignore" | head -n 1)"
  [[ "$first" == '**' ]] || { echo "${ignore}: birinchi qoida '**' bo'lishi shart" >&2; exit 1; }
  paths+=("$ignore")
  while IFS= read -r path; do
    [[ "$path" != *'*'* ]] || continue # `!**/.env.example` kabi naqshlar: yo'li baribir ro'yxatdagi papkada
    [[ "$context" == "." ]] || path="${context}/${path}"
    [[ -n "$(git ls-tree HEAD -- "$path")" ]] || { echo "${ignore}: ${path} git'da yo'q" >&2; exit 1; }
    paths+=("$path")
  done < <(sed -n 's/^!//p' "$ignore")
else
  echo "${ignore} yo'q" >&2
  exit 1
fi

{
  printf 'name=%s\nweek=%s\n' "$name" "$(date -u +%G-W%V)"
  env | grep '^BUILD_' | LC_ALL=C sort || true
  git ls-tree -r HEAD -- "${paths[@]}" | LC_ALL=C sort -u
} | sha256sum | cut -c1-32 | sed 's/^/src-/'
