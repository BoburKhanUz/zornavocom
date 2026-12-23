# ZoʻrNavo logotipi

Tasdiqlangan asosiy belgi: **oq lenta "Z" + oltin "Play"**. Shakl mahsulot egasi tomonidan tasdiqlangan —
uni o'zgartirmang, qayta chizmang va ichiga boshqa element (ekvalayzer ustunlari, to'lqin, nur, matn,
dekor) qo'shmang.

Manbalar (qora fonda):
- belgi — [`source/zornavo-logo-approved.png`](source/zornavo-logo-approved.png) (1254×1254);
- yozuv — [`source/zornavo-wordmark-approved.png`](source/zornavo-wordmark-approved.png) (1536×1024, oq geometrik
  "ZOʻRNAVO"; manbada `ʻ` qizil — mahsulot egasi qarori bilan brendda **oltin `#FACC15`**).

Barcha fayllar shu manbalardan [`../../scripts/build-logo-assets.py`](../../scripts/build-logo-assets.py) bilan
yaratiladi — qo'lda tahrirlamang, skriptni qayta ishga tushiring.

## Fayllar

| Fayl | Nima uchun |
| --- | --- |
| `mark.png` | Belgi, shaffof fon, 1024×1024 (manbadan ajratilgan rastr — eng aniq nusxa). Ikonkalar shundan olinadi. |
| `mark.svg` | Vektor belgi (konturlar + chiziqli gradientlar). Web, hujjatlar, katta o'lchamlar. |
| `mark-flat-white.svg` / `.png` | Bir rangli oq siluet: bildirishnoma ikonkasi, Android 13 monoxrom ikonka, to'q fondagi bosma. |
| `mark-flat-black.svg` | Bir rangli qora (`#09090b`) siluet: yorug' fon, hujjatlar, faks/muhr. |
| `icon-1024.png` | To'liq kvadrat ikonka (sof qora fon, burchaklar yumaloqlanmagan, belgi eni 62%). |
| `wordmark.svg` | Tasdiqlangan "ZOʻRNAVO" yozuvi (vektor), to'q fon uchun: harflar `currentColor` (fayl ichida `color="#ffffff"`), `ʻ` oltin `#FACC15`. |
| `wordmark-dark.svg` | Xuddi shu yozuv yorug' fon uchun: harflar `#09090b`, `ʻ` oltin. |
| `wordmark-model.json` | Yozuv vektor ma'lumotlari (bosh harf = 100 birlik). React komponentlari `@zornavo/brand/logo-wordmark` dan foydalanadi. |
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
- **Yozuv (wordmark).** Belgi yonida yoki ostida faqat tasdiqlangan maxsus yozuv (`wordmark.svg` /
  `@zornavo/brand/logo-wordmark`) ishlatiladi — oddiy shrift bilan terilgan matn emas. Harf shakllari, oraliqlari
  va nisbati o'zgartirilmaydi (cho'zish, qiya qilish, kontur/soya qo'shish taqiqlanadi).
  - **Minimal balandlik — 12 px** (ekranda; bosmada 3 mm). Kichikroq joyda yozuvsiz belgining o'zi ishlatiladi.
  - **`ʻ` belgisi faqat oltin `#FACC15`** — qizil (manbadagi), oq yoki boshqa rangda emas.
  - **Harflar faqat oq `#FFFFFF` (to'q fonda) yoki qora `#09090b` (yorug' fonda)** — boshqa rangga bo'yalmaydi.
  - Gorizontal lockupda yozuvning bosh harf balandligi ≈ belgi balandligining 47% i, belgi bilan vertikal markazda.
- **Matndagi nom.** Oddiy matnda (sarlavha, xabar, `aria-label`) nom har doim **ZoʻrNavo**: bosh Z va N,
  `ʻ` = U+02BB (apostrof `'` yoki `‘` emas) — `brand.name` (`@zornavo/brand`). Domen o'zgarmaydi: `zornavo.com`.
- **Taqiqlangan:** belgini cho'zish/qisish, aylantirish, soya/nur/kontur qo'shish, ranglarni almashtirish,
  lenta va Play'ni ajratish, ikonka ichiga ekvalayzer, to'lqin yoki boshqa dekor qo'shish.

## Platformalar (skript yaratadi)

| Joy | Fayl | Joylashuv |
| --- | --- | --- |
| iOS ikonka | `apps/mobile/assets/icon.png` | 1024, alfa kanalsiz, to'liq kvadrat (iOS o'zi yumaloqlaydi), belgi 62% |
| Android adaptive | `apps/mobile/assets/adaptive-icon.png` + `backgroundColor` `#09090b` | Belgi markazdan ≤ 0.295·kanvas radiusda (xavfsiz zona 66/108 dp = 0.306) — doira, tomchi, squircle, yumaloq kvadrat niqoblari kesmaydi |
| Android 13 monoxrom | `apps/mobile/assets/adaptive-icon-monochrome.png` | Oq siluet, foreground bilan bir xil joylashuv |
| Splash (native) | `apps/mobile/assets/splash-icon.png`, `imageWidth: 200` | Faqat belgi, markazdan ≤ 0.38·kanvas (76 dp < Android 12+ niqobi 96 dp) |
| Splash (intro) | `apps/mobile/assets/brand/splash/*` + `src/components/brand/splashGeometry.ts` | Animatsion intro: belgi (native bilan bir xil kanvas), Play silueti (nur), oltin nur, katta yozuv harflari va `ʻ` alohida (≤ 340 dp) |
| Bildirishnoma | `apps/mobile/assets/notification-icon.png` (96 px), rang `#facc15` | Oq siluet, shaffof fon |
| Ilova ichida | `apps/mobile/assets/brand/mark{,@2x,@3x}.png` | `ZornavoMark` komponenti (40 pt) |
| Kirish ekranlari | `apps/mobile/assets/brand/wordmark-lg{,@2x,@3x}.png` | `BrandLockup` (belgi 48 pt + yozuv, bosh harf 23 pt) |
| Web/Studio/Admin | `public/icon.svg`, `public/favicon.ico` (16/32/48), apple-touch-icon 180 | Qora yumaloq kvadrat (favicon), to'liq kvadrat (Apple) |
| PWA | `apps/web/public/icons/icon-{192,512}.png`, `maskable-512.png` | Maskable: belgi radiusi ≤ 0.37 (xavfsiz zona 0.40) |
| OpenGraph | `apps/web/src/app/opengraph-image.png` | 1200×630, `#09090b` fon, vertikal lockup |
| Email sarlavhasi | `apps/web/public/brand/lockup-email@2x.png` | Gorizontal lockup, `#09090b` fon, 326×80 (40 px balandlikda ko'rsatiladi); URL = `PUBLIC_WEB_URL` + `/brand/lockup-email@2x.png` |
| PDF (shartnoma) | `apps/worker/src/privacy/contract-pdf.ts` | Vektor: bir rangli qora belgi (`flat`, `#09090b`) + yozuv (harflar `#09090b`, `ʻ` oltin) — oq qog'oz |
| Lockup (web/panel) | `Logo` (`apps/web`), `BrandLockup` / `ZornavoWordmark` (`@zornavo/panel-ui`) | Inline SVG, `role="img"`, `aria-label` = `brand.name` |

## Qayta yaratish

```bash
pip install -r packages/brand/scripts/requirements.txt   # libcairo2 tizimda bo'lishi kerak
python3 packages/brand/scripts/build-logo-assets.py                 # trace + trace-wordmark + export
python3 packages/brand/scripts/build-logo-assets.py trace-wordmark  # faqat yozuvni qayta vektorlash
python3 packages/brand/scripts/build-logo-assets.py export          # faqat platforma fayllari
pnpm --filter @zornavo/brand build                                  # logo-mark.ts, logo-wordmark.ts → dist
```

Vektorlash usuli: belgi fondan yorqinlik bo'yicha ajratiladi (tashqi nur tashlanadi), lenta burilish
chiziqlari bo'yicha 3 yuzaga bo'linadi, har bir kontur potrace bilan Bézier egri chiziqlarga o'giriladi va
har bir yuza rangi eng mos yo'nalishdagi chiziqli gradient bilan yaqinlashtiriladi. Natija manbadan kichik
o'lchamlarda farq qilmaydi; katta o'lchamda lenta soyalari biroz soddalashgan (ikonkalar shuning uchun
rastr `mark.png` dan olinadi).

Yozuvni vektorlash: oq harflar va qizil `ʻ` alohida ajratiladi (qizg'ish piksellar → `ʻ`), subpiksel kontur
olinadi, uzun to'g'ri qirralar chiziqqa moslanadi (qo'shni chiziqlar kesishmasi — o'tkir burchak), yumaloq qismlar
(O, R) qo'shni chiziqlarga urinma Bézier egri bilan yaqinlashtiriladi (xatolik ≤ 0.3 manba pikseli). potrace bu
geometrik harflarda to'g'ri qirralarni to'lqinlantirib, burchaklarni yumaloqlagani uchun yozuvda ishlatilmaydi.
