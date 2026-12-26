# Mobil moslashuvchanlik auditi

Sana: 2026-12-25. Holatlar: **PASS** — ishga tushdi va o'tdi, **FAIL**, **BLOCKED** — muhit yo'q, **NOT TESTED**.

## Natija

| Tekshiruv | Qayerda | Holat |
|---|---|---|
| Barcha ekranlar oxirigacha aylantirilib, 8 o'lcham, shrift/til/holat variantlari (1062 surat) | Brauzer simulyatsiyasi | PASS — 0 xato. 2026-12-26 gacha audit faqat ekranning birinchi ko'rinishini tekshirgan; kengaytirilgach topilgan xatolar tuzatildi (pastda) |
| Typecheck, ESLint, komponent va mantiq testlari (617) | Node | PASS |
| Vizual taqqoslash (116 baseline, 320x640 va 393x852) | Brauzer simulyatsiyasi | PASS — 116/116 bir xil. Obuna ekranining 6 ta yangi surati 2026-12-26 da egasining tasdig'i bilan qo'shildi (almashtirish emas). `android-320x640__login` 2026-12-26 da egasining tasdig'i bilan yangilandi (`LOGIN_320_BASELINE_REVIEW.md`) |
| Android: Maestro oqimlari | GitHub Actions emulyatori | PASS — 7 profilda 31/31 (f68d4f5), shu jumladan 320 dp o'zbekcha va ruscha. Oldingi yurish suratida topilgan so'z bo'linishi tuzatilgani shu yurish suratlarida ko'rildi |
| Ketma-ket ochilish, yangi versiya (500 marta) | GitHub Actions emulyatori | PASS — 500/500, yiqilish 0, osilish 0. Eski versiyada 500 dan 4 ta (3 tasida izi bor) (`LAUNCH_CRASH_REPORT.md`) |
| iOS Simulator | — | BLOCKED: macOS + Xcode yo'q |
| Haqiqiy Android / iPhone | — | NOT TESTED |
| Yorug' mavzu | — | NOT TESTED: ilovada yorug' mavzu yo'q (dizayn qarori) |
| Telefonda landshaft | — | NOT TESTED: telefon portretda qulflangan. Planshet landshafti (1024x768) — PASS (simulyatsiya) |

## Ochiq qolgan masalalar

1. **Bosh sahifada logo ortidagi kulrang to'rtburchak — OCHIQ.** Haqiqiy Android qurilmada tekshirilmagan (NOT TESTED). Emulyatorda sinaldi
   (`evidence/logo-fokus-emulyator.png`): oddiy ochilishda yo'q, Tab tugmasidan keyin (klaviatura fokusi) chiqadi, barmoq tekkach
   yo'qoladi. Demak Android'ning fokus belgisi, lekin haqiqiy telefonda ko'rilmaguncha yopilmaydi.
2. **Tozalangandan keyingi uzoq ochilish — OCHIQ.** Bir yurishda 4 marta (4–44 daqiqa), keyingi 1000 ochilishda takrorlanmadi, sababi noma'lum.
3. **Hermes + GWP-ASan xatosi** — chetlab o'tildi, ildizi Hermes'da (`LAUNCH_CRASH_REPORT.md`).
4. **Haqiqiy Android va iPhone** — NOT TESTED; iOS build — BLOCKED.

Baseline tasdig'i production release'ga ruxsat emas.

**Relizga tayyorlik:** maket bo'yicha brauzer simulyatsiyasida ma'lum xato qolmadi. iOS build va kamida bitta haqiqiy iPhone hamda Android
telefonda tekshirilmaguncha "to'liq tasdiqlangan" deb bo'lmaydi.

## Tekshirilgan o'lchamlar

Android 320x640, 360x800, 412x915, 768x1024; iPhone 375x667, 393x852, 430x932; planshet landshafti 1024x768.
320x640 da qo'shimcha: shrift 120% va 150%, ru, uz-Cyrl, en. 393x852 da shrift 150%. Ikkalasida yuklanish, bo'sh va xato holatlari
(shu holati bor ekranlarda). Klaviatura ochiq holati — matn maydonli ekranlarda. Ekranlar ro'yxati: `MOBILE_SCREEN_INVENTORY.md` (46 marshrut,
58 holat).

## Topilgan va tuzatilgan xatolar

| Muammo | Qayerda | Yechim |
|---|---|---|
| 320 dp da oltin ijro tugmasi ekrandan chiqib ketardi | albom va boshqa detal ekranlar | `DetailLayout`, `ActionsEnd`: oraliq kichraydi, kerak bo'lsa qatorga o'tadi |
| Android'da klaviatura matn maydonini yopardi | hisob, to'lov, murojaat, kirish usullari | yangi `FormScrollView` (fokusdagi maydonga aylantiradi) |
| Katta shriftda matn kesilardi (qat'iy balandlik) | `GenreTile`, `Button` | `minHeight`, 2 qatorli tugma |
| Sarlavha amal tugmalari bilan to'qnashardi yoki so'z o'rtasidan bo'linardi | bildirishnomalar, kirish usullari | `ScreenHeader` 360 dp dan tor ekranda kichrayadi |
| Tugmalar nom va tafsilotni siqardi | sessiyalar, kirish usullari, bildirishnomalar | tafsilot pastki qatorga |
| "Ежемесячно" so'z o'rtasidan bo'linardi | Premium davr tanlovi | faqat uzun variant o'raladi |
| Sovuq havolada ism maydoni bo'sh ochilardi | profilni tahrirlash | forma ma'lumot kelgach ochiladi |
| Yo'q pleylistni tahrirlash — bo'm-bo'sh ekran | `playlist/edit/[id]` | "Topilmadi" holati |
| Janrlar yuklanmasa jim qolardi | qidiruv | xato + "Qayta urinish" |
| Yuklanish paytida orqaga tugmasi yo'q edi | detal ekranlar | `DetailSkeleton` ga qo'shildi |
| 44 dp dan kichik bosish joylari; mini-pleyer ortida ko'rinib turgan matn | ko'p ekran | `hitSlop`; pastki panel foni |
| Planshetda sarlavha kontent bilan bir chiziqda emas edi | to'lov ekranlari | `contentColumn` |

Kengaytirilgan audit (2026-12-26) topganlari:

| Muammo | Qayerda | Yechim |
|---|---|---|
| Karta nomi harfma-harf bo'linardi, "O'chirish" ekrandan chiqardi | faol obuna (320 dp) | karta tugmalari alohida qatorda, `textBasis` + `flexWrap` |
| Promokodning "Qo'llash" tugmasi ekrandan chiqib turardi (brauzerda ko'rilgan) | Premium (320-375 dp) | maydonga `minWidth: 0` |
| Tavsiya kartalari ekrandan keng | video (320 dp) | kenglik ekrandan hisoblanadi |
| Uzun so'z o'rtasidan bo'linardi | haftalik kashfiyot, kayfiyat, janr plitkasi, maxfiylik | shrift chegarasi, muqova soni, chekkalar |
| "To'lov kechikdi" yorlig'i kontrasti 4,3 | faol obuna | fon xiralashtirildi (4,5+) |

**Brauzer va telefon farqi (emulyator suratida topildi).** Profilda "Bildirishnomalar" so'zi 320 dp da bo'linib qolgan edi, brauzer auditi
buni ko'rmagan: brauzer sig'magan qiymatni keyingi qatorga tushiradi, React Native'ning Yoga dvigateli esa `flexShrink: 1` matnni siqadi.
Yoga'da alohida takrorlandi. Shu naqsh 7 faylda bor ekan (profil, maxfiylik, profilni tahrirlash, kirish usullari, obuna, sessiyalar, to'lov
panellari) — hammasi `minWidth` / `flexShrink: 0` ga o'tkazildi, `check.js` endi bu naqshni rad etadi. Faol obuna ekrani emulyatorda
hali ko'rilmagan (NOT TESTED): u yerdagi oqimlarda faol obunali foydalanuvchi yo'q.

Brend, logo, ranglar va navigatsiya o'zgarmadi.

## Emulyator yurishlari

1-yurish (06796d5), Pixel 6 AVD, Android 14:

- Yiqilgan 4 oqim — sinov ssenariysi xatosi: ilova xavfsizlik uchun ichki ekranlarni (murojaat, hisob, sessiyalar) tashqi havoladan
  ochmaydi. Himoya o'zgartirilmadi, oqimlar menyu orqali yuradigan qilindi.
- `playlist-edit-404`, `charts`, `login-methods`, `sessions` suratlari noto'g'ri ekranniki edi (oqim ekranni tekshirmagan). Endi har surat
  oldidan ekran tekshiriladi.
- 768x1024 va 150% shrift yurmadi: o'lcham almashganda emulyator uzildi. Piksel zichligi kamaytirildi, planshet oxiriga o'tkazildi.
- Emulyator topgan haqiqiy xato: 320 dp telefonda kirish ekranidagi raqam boshi ("90") kesilgan edi. `phoneFieldFit` bilan tuzatildi,
  brauzer auditiga `input-cut` tekshiruvi qo'shildi (eski maketda xatoni ushlashi sinab ko'rilgan).

2-yurish (6cd1cfd): 320x640, 360x800, 360x800 + 150% shrift, 412x915, 768x1024 — 21 oqimning hammasi o'tdi. Suratlarda ko'rildi: klaviatura
ochiqligida raqam, mavzu va xabar maydonlari ko'rinadi; raqam 320 dp da ham to'liq. Suratlardan topilgan va keyin tuzatilgan:

- 150% shriftda detal ekranning yuqori sarlavhasida bosh harf kesilardi (`DetailLayout`). 3-yurishda (1a939ab, 21/21 PASS) birinchi
  tuzatish yordam bermagani ko'rindi. Sabab: Android qisqargan markaziy matnni surib chizadi. `DetailLayout`, `Cards`, `track/[id]` da
  markazlash konteynerga o'tkazildi, `mobile:qa:check` ga qoida qo'shildi. 4-yurishda (009b9af) harf to'liq — PASS.
- Ba'zi `home-guest` / `profile-guest` suratlari ekran almashib ulgurmasidan olingan edi — oqimga kutish qo'shildi.

- 4-yurishda ilova 26 ochilishdan birida yiqildi (SIGSEGV; 4 yurish jami: 93 dan 1). Iz Hermes'ning ochiq xatosiga mos
  (https://github.com/facebook/hermes/issues/2225): Android 14+ GWP-ASan, x86_64. ARM telefonlarda xabar qilinmagan. Chora:
  `android:gwpAsanMode="never"`. Yiqilish tasodifiy (~1%), shuning uchun bitta toza yurish uni to'liq isbotlamaydi.
- Ba'zi suratlarda logo ortidagi kulrang to'rtburchak — taxminan Android'ning klaviatura/adb fokus belgisi (barmoq bilan ishlatganda
  chiqmaydi); haqiqiy telefonda ko'rib tasdiqlash kerak.
- Oqimlar ingliz tilida yuradi; 320 dp da qo'shimcha o'zbekcha (lotin) va ruscha profil bor. Kirillcha emulyatorda sinalmagan.

## Cheklovlar va qolgan ishlar



- Brauzer simulyatsiyasi haqiqiy klaviaturani, native Switch, tizim Dynamic Type va GPU effektlarini ko'rsatmaydi. Katta shrift QA kaliti bilan
  taqlid qilinadi.
- Faol obuna ekrani endi demo holatlar bilan qamralgan: `family`, `past_due` (a'zolar, kartalar, tarif almashtirish, uzaytirish).
- Baseline'ga kirmagan (vaqtga bog'liq): `otp`, `presale`, `presale-return`. Ular auditda tekshiriladi, surat solishtirishda emas.
- Uzun nomlar uch nuqta bilan qisqaradi (info darajasidagi topilma) — ataylab.

## Suratlar va natijalar qayerda

- `apps/mobile/screenshots/baseline/` — tasdiqlangan suratlar va `approvals.json` (sababi bilan).
- `apps/mobile/screenshots/current/`, `diff/`, `apps/mobile/.mobile-qa/report.md` — har yurishda yaratiladi, git'ga kirmaydi.
- Emulyator: "Android APK" ishidagi `maestro-android-*` artefakti.

Vositalar va skill'lar: `MOBILE_QA_SKILLS.md`. Loyiha tahlili: `MOBILE_QA_PROJECT_ANALYSIS.md`.
