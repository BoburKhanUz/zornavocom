# 320 dp kirish ekrani: eski va yangi surat

Holat: **egasi 2026-12-26 da tasdiqladi**. Faqat `android-320x640__login` baseline'i yangilandi, qolgan 109 tasiga tegilmadi.
Eski surat Git tarixida: `git show 06796d5:apps/mobile/screenshots/baseline/android-320x640__login.png`.

Bu tasdiq faqat shu suratga tegishli va **production release'ga ruxsat emas**: haqiqiy Android va iPhone tekshiruvlari qilinmagan.

Suratlar: `evidence/login-320/` — `eski-yangi.png` (bo'sh va to'ldirilgan maydon), `eski-yangi-past.png` (pastga aylantirilgan),
`eski-yangi-emulyator.png` (Android emulyator, klaviatura ochiq). Birinchi ikkitasi brauzer simulyatsiyasi: 320x640 dp, 2x,
xavfsiz hudud tepada 24 dp, pastda 48 dp. Eski kod: 8ddaba1, yangi kod: 95df000.

| Element | Eski (dp) | Yangi (dp) | Xulosa |
|---|---|---|---|
| Logo | x24 y76, 209x48 | shu | bir xil |
| Yopish tugmasi | x8 y28, 44x44 | shu | bir xil, xavfsiz hudud (24 dp) ostida |
| Sarlavha, izoh, "Telefon raqam" | — | shu | bir xil |
| Raqam maydoni ramkasi | x24 y338, 272x60 | shu | bir xil |
| Prefiks bloki (bayroq, +998) | kengligi 104,1 | 90,1 | ichki joy 14 → 8, oraliq 6 → 4 |
| Raqam yozuvi | 20 px, joyi 129,9 — **kesilgan** | 18 px, joyi 149,9 — sig'adi | tuzatildi |
| Yashil belgi | x259 | x265 | 6 dp o'ngga |
| "Kod olish" va boshqa tugmalar | 272x54 | shu | bir xil |
| Chap/o'ng chekka | 24 / 24 | shu | bir xil |
| Pastki matn (aylantirilganda) | y532–568 | shu | bir xil, pastki 48 dp hududga kirmaydi |

- Farq bor soha: x34–285, y358–377 dp — faqat raqam maydoni ichi (piksellarning 0,9%). Pastki qismda farq 0%.
- Yangi suratda ekran chetidan chiqqan yoki kesilgan element: 0 (uchala holatda ham).
