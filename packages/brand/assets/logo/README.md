# ZoʻrNavo logotipi

Tasdiqlangan asosiy belgi: **oq lenta "Z" + oltin "Play"**. Shakl mahsulot egasi tomonidan tasdiqlangan —
uni o'zgartirmang, qayta chizmang va ichiga boshqa element (ekvalayzer ustunlari, to'lqin, nur, matn,
dekor) qo'shmang.

Manba: [`source/zornavo-logo-approved.png`](source/zornavo-logo-approved.png) (1254×1254, qora fonda).
Barcha fayllar shu manbadan [`../../scripts/build-logo-assets.py`](../../scripts/build-logo-assets.py) bilan
yaratiladi — qo'lda tahrirlamang, skriptni qayta ishga tushiring.

## Fayllar

| Fayl | Nima uchun |
| --- | --- |
| `mark.png` | Belgi, shaffof fon, 1024×1024 (manbadan ajratilgan rastr — eng aniq nusxa). Ikonkalar shundan olinadi. |
| `mark.svg` | Vektor belgi (konturlar + chiziqli gradientlar). Web, hujjatlar, katta o'lchamlar. |
| `mark-flat-white.svg` / `.png` | Bir rangli oq siluet: bildirishnoma ikonkasi, Android 13 monoxrom ikonka, to'q fondagi bosma. |
| `mark-flat-black.svg` | Bir rangli qora (`#09090b`) siluet: yorug' fon, hujjatlar, faks/muhr. |
| `icon-1024.png` | To'liq kvadrat ikonka (sof qora fon, burchaklar yumaloqlanmagan, belgi eni 62%). |
| `wordmark.svg` | "ZoʻrNavo" yozuvi — Inter 800 konturlari (shrift kerak emas), `ʻ` oltin. |
| `lockup-horizontal.svg` | Belgi + yozuv yonma-yon (to'q fon uchun). |
| `lockup-vertical.svg` | Belgi tepada, yozuv ostida (splash, OpenGraph). |
| `mark-model.json` | Vektor ma'lumotlari (skriptning 2-bosqichi uchun). React komponentlari `@zornavo/brand/logo-mark` dan foydalanadi. |

## Qoidalar

- **Fon.** Belgi to'q fonda ishlatiladi: sof qora `#000000` yoki brend foni `#09090b`. Oq lenta yorug' fonda
  ko'rinmaydi — yorug' fonda `mark-flat-black.svg` ishlating.
- **Bo'sh joy.** Belgi atrofida kamida belgi enining **25%** i bo'sh qoldiriladi (lockupda yozuv ham shu
  zonadan tashqarida). Ikonkalarda belgi kanvas enining 62% dan oshmaydi.
- **Minimal o'lcham.** Rangli belgi — **24 px** (ekranda) / 8 mm (bosmada). Bundan kichigi uchun
  (favicon 16 px, status bar) faqat qora fonli ikonka yoki bir rangli siluet.
- **Ranglar.** Lenta — oq/och kulrang-binafsha soyalar (manbadagidek). Play — oltin gradient
  `#FDE047` / `#FACC15` → `#F59E0B`. Yozuv: oq `#FFFFFF`, `ʻ` — `#FACC15`. Boshqa rang kombinatsiyalari
  ishlatilmaydi.
- **Yozuv.** Har doim **ZoʻrNavo**: bosh Z va N, `ʻ` = U+02BB (apostrof `'` yoki `‘` emas), Inter 700/800.
  Domen esa o'zgarmaydi: `zornavo.com`.
- **Taqiqlangan:** belgini cho'zish/qisish, aylantirish, soya/nur/kontur qo'shish, ranglarni almashtirish,
  lenta va Play'ni ajratish, ikonka ichiga ekvalayzer, to'lqin yoki boshqa dekor qo'shish.

## Platformalar (skript yaratadi)

| Joy | Fayl | Joylashuv |
| --- | --- | --- |
| iOS ikonka | `apps/mobile/assets/icon.png` | 1024, alfa kanalsiz, to'liq kvadrat (iOS o'zi yumaloqlaydi), belgi 62% |
| Android adaptive | `apps/mobile/assets/adaptive-icon.png` + `backgroundColor` `#09090b` | Belgi markazdan ≤ 0.295·kanvas radiusda (xavfsiz zona 66/108 dp = 0.306) — doira, tomchi, squircle, yumaloq kvadrat niqoblari kesmaydi |
| Android 13 monoxrom | `apps/mobile/assets/adaptive-icon-monochrome.png` | Oq siluet, foreground bilan bir xil joylashuv |
| Splash | `apps/mobile/assets/splash-icon.png`, `imageWidth: 200` | Belgi + yozuv kvadratning ichki doirasida (Android 12+ splash ikonka niqobi) |
| Bildirishnoma | `apps/mobile/assets/notification-icon.png` (96 px), rang `#facc15` | Oq siluet, shaffof fon |
| Ilova ichida | `apps/mobile/assets/brand/mark{,@2x,@3x}.png` | `ZornavoMark` komponenti (40 pt) |
| Web/Studio/Admin | `public/icon.svg`, `public/favicon.ico` (16/32/48), apple-touch-icon 180 | Qora yumaloq kvadrat (favicon), to'liq kvadrat (Apple) |
| PWA | `apps/web/public/icons/icon-{192,512}.png`, `maskable-512.png` | Maskable: belgi radiusi ≤ 0.37 (xavfsiz zona 0.40) |
| OpenGraph | `apps/web/src/app/opengraph-image.png` | 1200×630, `#09090b` fon, vertikal lockup |

## Qayta yaratish

```bash
pip install -r packages/brand/scripts/requirements.txt   # libcairo2 tizimda bo'lishi kerak
python3 packages/brand/scripts/build-logo-assets.py         # trace + export
python3 packages/brand/scripts/build-logo-assets.py export  # faqat platforma fayllari
pnpm --filter @zornavo/brand build                          # logo-mark.ts → dist
```

Vektorlash usuli: belgi fondan yorqinlik bo'yicha ajratiladi (tashqi nur tashlanadi), lenta burilish
chiziqlari bo'yicha 3 yuzaga bo'linadi, har bir kontur potrace bilan Bézier egri chiziqlarga o'giriladi va
har bir yuza rangi eng mos yo'nalishdagi chiziqli gradient bilan yaqinlashtiriladi. Natija manbadan kichik
o'lchamlarda farq qilmaydi; katta o'lchamda lenta soyalari biroz soddalashgan (ikonkalar shuning uchun
rastr `mark.png` dan olinadi).
