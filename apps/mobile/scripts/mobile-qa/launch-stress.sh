#!/usr/bin/env bash
# Sovuq ochilish sinovi: ilova N marta KETMA-KET yopilib ochiladi, har safar jarayon tirikligi va native/JS yiqilish tekshiriladi.
# Ishlatish: launch-stress.sh <apk> <N> <natija papkasi> [majburiy namunalash soni] [tozalashdan keyingi kutish, s]
# Holatlar: OK; YIQILDI (native/JS yiqilish yoki jarayon yo'qolishi); OSILDI (30 s ichida birinchi kadr chizilmadi — dalil yoziladi).
# Har ikkinchi ochilishdan oldin ma'lumotlar tozalanadi (yangi o'rnatilgandek). Chiqish kodi 1 — yiqilish bo'lgan.
set -uo pipefail
APK=$1 N=$2 OUT=$3 FORCED=${4:-0} CLEAR_WAIT=${5:-0}
PKG=${MOBILE_QA_APP_ID:-com.zornavo.app.preview}
ADB=${ADB:-adb}
mkdir -p "$OUT"
"$ADB" install -r "$APK" >/dev/null || { echo "O'rnatilmadi"; exit 2; }
ACT=$("$ADB" shell cmd package resolve-activity --brief "$PKG" | tail -1 | tr -d '\r')

series() { # $1 nom, $2 soni
  local name=$1 count=$2 ok=0 bad=0 hung=0 invalid=0 i pid1 pid2 crash status
  echo "n,tozalangan,holat,ishga_tushish_ms" > "$OUT/$name.csv"
  for ((i = 1; i <= count; i++)); do
    local clear=0
    "$ADB" shell am force-stop "$PKG"
    if ((i % 2 == 0)); then "$ADB" shell pm clear "$PKG" >/dev/null; clear=1; sleep "$CLEAR_WAIT"; fi
    "$ADB" logcat -b crash -c; "$ADB" logcat -b main,system -c
    local start ms
    start=$(timeout 30 "$ADB" shell am start -W -n "$ACT" | tr -d '\r')
    ms=$(sed -n 's/^TotalTime: //p' <<<"$start")
    pid1=$("$ADB" shell pidof "$PKG" | tr -d '\r')
    sleep 3
    pid2=$("$ADB" shell pidof "$PKG" | tr -d '\r')
    crash=$("$ADB" logcat -b crash -d | grep -c "$PKG")
    if ! "$ADB" get-state >/dev/null 2>&1; then status=EMULYATOR_UZILDI; invalid=$((invalid + 1))
    elif ((crash > 0)) || [ -z "$pid2" ] || { [ -n "$pid1" ] && [ "$pid1" != "$pid2" ]; }; then
      status=YIQILDI; bad=$((bad + 1))
      "$ADB" logcat -b crash -d > "$OUT/$name-crash-$i.txt"
    elif [ -z "$ms" ]; then
      # Vaqt qaytmadi: osilish. Sabab uchun tizim jurnali, ekran va hozirgi oyna saqlanadi.
      status=OSILDI; hung=$((hung + 1))
      "$ADB" logcat -b main,system,crash -d > "$OUT/$name-hang-$i.txt"
      "$ADB" exec-out screencap -p > "$OUT/$name-hang-$i.png"
      { echo "$start"; "$ADB" shell dumpsys activity activities | grep -E "ResumedActivity|$PKG" | head -20; } > "$OUT/$name-hang-$i-activity.txt"
    else status=OK; ok=$((ok + 1)); fi
    echo "$i,$clear,$status,${ms:-}" >> "$OUT/$name.csv"
    if ((i % 25 == 0)) || [ $status != OK ]; then echo "$name $i/$count: ok=$ok yiqildi=$bad osildi=$hung yaroqsiz=$invalid"; fi
  done
  echo "NATIJA $name: jami=$count ok=$ok yiqildi=$bad osildi=$hung yaroqsiz=$invalid" | tee -a "$OUT/summary.txt"
  [ $bad -eq 0 ] && [ $hung -eq 0 ] && [ $invalid -eq 0 ]
}

rc=0
series oddiy "$N" || rc=1
if ((FORCED > 0)); then
  # Diagnostika: GWP-ASan har ochilishda majburan so'raladi (odatda ~1%). Natija alohida, chiqish kodiga ta'sir qilmaydi.
  "$ADB" shell setprop "libc.debug.gwp_asan.process_sampling.$PKG" 1
  echo "sysprop: $("$ADB" shell getprop "libc.debug.gwp_asan.process_sampling.$PKG")"
  series majburiy "$FORCED" || true
fi
exit $rc
