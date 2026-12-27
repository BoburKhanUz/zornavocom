# Ochilishdagi yiqilish: sinov natijalari (2026-12-26)

Muhit: GitHub Actions, Android 14 (API 34) **x86_64 emulyator**, demo (mock) APK. Haqiqiy telefon va iPhone — **NOT TESTED**.
Har yurishda bitta emulyatorda 250 ta ketma-ket sovuq ochilish, har ikkinchisidan oldin ilova ma'lumotlari tozalanadi.
Skript: `apps/mobile/scripts/mobile-qa/launch-stress.sh`, ish: `.github/workflows/mobile-launch-stress.yml`.

- "Eski" — 009b9af (tuzatishsiz), "yangi" — 95df000 (`android:gwpAsanMode="never"`). Ilova kodi bir xil, farq faqat manifestda.

## Oddiy ochilish

| Yurish | Versiya | Bajarildi | Yiqildi | Holat |
|---|---|---|---|---|
| 1 (51885785367) | eski | 500/500 | 6 | tugadi |
| 1 (51885785367) | yangi | 367/500 | 0 | **tugamadi** — vaqt limiti (quyida "Uzoq kutish") |
| 2 (51893973307) | eski | 500/500 | 4 | tugadi |
| 2 (51893973307) | yangi | **500/500** | **0** | tugadi — PASS |
| Jami | eski | 1000 | 10 (1,0%) | |
| Jami | yangi | 867 | 0 | |

10 ta holatdan **9 tasida** iz bir xil: `SIGSEGV`, `android_unsafe_frame_pointer_chase` ← `gwp_asan` ← `libhermesvm.so`.
1 tasida (2-yurish, eski, 52-ochilish, ma'lumot tozalangandan keyin) jarayon yo'qolgan, lekin yiqilish jurnali bo'sh — **sababi noma'lum**.
Tozalash buyrug'i jarayonni to'xtatgan bo'lishi mumkin, isboti yo'q.
Agar xato 0,9% ehtimol bilan qolgan bo'lsa, 867 ochilishda birorta ham chiqmaslik ehtimoli taxminan 0,04%.

## Majburiy diagnostika

GWP-ASan tizim xususiyati (`libc.debug.gwp_asan.process_sampling.*`) bilan har ochilishda majburan yoqilganda:

| Versiya | Ochilish | Yiqildi |
|---|---|---|
| eski | 160 | 160 |
| yangi | 80 | 79 |

- Sabab shu bilan tasdiqlandi: yiqilish GWP-ASan yoqilganda yuz beradi.
- Bu tizim xususiyati manifestdagi `never` dan ustun keladi. Ya'ni bizning o'zgarish xatoning o'zini emas, uni ishga tushiradigan ~1% li
  tasodifiy tanlovni o'chiradi. Oddiy telefonda bu xususiyat qo'yilmagan bo'ladi, uni adb bilan ishlab chiquvchi yoqadi.
- Ildiz xato Hermes'da: https://github.com/facebook/hermes/issues/2225. Tuzatilgan versiya chiqqach Hermes yangilanadi va `never` olib tashlanadi.

## Ochiq qolgan: uzoq kutish

1-yurishda yangi versiyaning 4 ta ochilishi 243 s, 702 s, 2419 s va 2653 s davom etdi, keyin ilova ochildi. Hammasi ma'lumot tozalangandan keyin.
Eski versiyada bunday bo'lmadi. 2-yurishda 30 s chegara qo'yildi: ikkala versiyada 1000 ochilishda **0 ta** osilish. **Sabab aniqlanmadi**:
1-yurishda jurnal saqlanmagan. Qaytarilsa, skript endi jurnal va ekran suratini saqlaydi.

Dalillar: `evidence/launch-stress/` (har ochilish CSV da, bitta yiqilish izi).
