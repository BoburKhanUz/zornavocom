# Yakuniy SEO, AI qidiruv va tezlik hisoboti

2026-12-29. Oldingi hisobotlarning davomi. Saytga 2026-12-29 da chiqarildi (natijasi 8-bo'limda). Loyiha Next.js/React (Laravel/Alpine.js emas) —
topshiriqdagi Alpine.js bandlari React gidratsiyasi va JavaScript bo'laklariga nisbatan bajarildi.

## 1. Bajarilgan o'zgarishlar

### Tezlik
| Sabab | Yechim |
| --- | --- |
| `@zornavo/shared` faqat CommonJS edi: har sahifaga butun Zod (ikki nusxa) va admin/studio kontraktlari tushardi | Qo'shimcha ESM yig'ma + `sideEffects: false` |
| Yopiq oynalar (pleyer, navbat, kirish, qidiruv, menyu, Premium...) kodi har sahifada | Birinchi harakatda oldindan olinadi, ochilganda o'rnatiladi (`lazy-overlays.tsx`) |
| Animatsiya kutubxonasi to'liq yuklanardi | `LazyMotion`: dvigatel alohida bo'lak |
| 4 tildagi billing matni va API xato jadvali JavaScript ichida | Faqat tanlangan til, sahifa bilan |
| Bosh sahifada WebGL fon birinchi soniyada ishga tushardi | Avval shu rangli CSS gradient, WebGL sahifa bo'shagach |
| Ekrandan pastdagi 5 ta muqova "yuqori ustuvor" edi | Oddiy kech yuklanish |
| Kontent skeletdan keyin (React 300 ms ushlab turadi) chiqardi | Mehmonga birinchi ochilishda skeletsiz tayyor keladi |

Shrift: Inter `font-display: swap`, faqat kerakli qism (48 KB) yuklanadi — o'zgarish kerak bo'lmadi.

### Texnik SEO
- Yo'q trek, albom, artist, pleylist, janr, kayfiyat va klip — **haqiqiy HTTP 404** (noto'g'ri formatdagi id ham).
  Server API javob bermasa 404 emas, sahifa ochiladi.
- Yo'q "Erta tinglash" sahifasi indekslanmaydi (status 200 bo'lib qoladi).
- Mualliflar ro'yxati doim HTML'da (avval faqat yorliq bosilganda paydo bo'lardi).
- **Xato tuzatildi:** bastakor va so'z muallifi trek sahifasida "Ijrochi" deb ko'rsatilardi.

### Tuzilgan ma'lumot
| Sahifa | Turi |
| --- | --- |
| Trek | MusicRecording → MusicComposition (bastakor, so'z muallifi: Person), MusicAlbum, MusicGroup |
| Albom / Artist / Pleylist | MusicAlbum / MusicGroup / MusicPlaylist (oldingidek) |
| Janr, kayfiyat | CollectionPage + ItemList (yangi) |
| Klip | **VideoObject berilmaydi**: ko'rish uchun akkaunt kerak, Google esa sahifada ko'riladigan videoni talab qiladi |

AI treklarda "bastakor" (masalan, xizmat nomi) odam deb belgilanmaydi. `publisher` qo'yilmagan: ZoʻrNavo platforma,
qo'shiqlar noshiri emas; haqiqiy leybl ma'lumoti trek javobida yo'q. Reyting va sharh yo'q.

### Ijtimoiy tarmoqlar
Muqova: 640×640 JPEG (tekshirilgani 107 KB), o'lchami `og:image:width/height` da; Telegram, Facebook, WhatsApp va X bitta teglar
to'plamini o'qiydi, alohida nusxa kerak emas. Trek/albom — kvadrat kichik karta, boshqa sahifalar — 1200×630 brend rasmi.

## 2. O'lchangan natijalar

Bir mashina, bir xil namunaviy ma'lumot. "Oldin" — shu ishdan oldingi holat (0677dc6). Lighthouse mobil profil, 3 martadan mediana.

| Ko'rsatkich | Bosh: oldin | Bosh: hozir | Trek: oldin | Trek: hozir |
| --- | --- | --- | --- | --- |
| Performance | 50 | **72** | 66 | **75** |
| LCP (sekin telefon modeli) | 8,4 s | **1,4 s** | 4,5 s | **3,3 s** |
| LCP (haqiqiy chizilish) | 0,57 s | 0,26 s | 0,53 s | 0,46 s |
| TBT | 1 129 ms | **1 719 ms (yomonroq)** | 716 ms | 704 ms |
| CLS | 0,001 | 0,001 | 0,001 | 0,001 |
| Uzatilgan JavaScript | 643 KB | 431 KB | 611 KB | 406 KB |

Mahsulot yig'masida birinchi yuklanadigan JavaScript (siqilgan): bosh 495 → **292 KB**, trek 483 → **274 KB**, huquqiy sahifalar
319 → **111 KB**, umumiy qism 314 → **107 KB**.

**TBT haqida.** Oldingi ishda TBT oshmagan, tushgan edi (2 536 → 1 372 ms); o'shanda yomonlashgani LCP edi. Hozir bosh sahifada
Lighthouse TBT'si oshdi: sinov mashinasida GPU yo'q, WebGL fon kadrlarini protsessor chizadi va model ularni 4 ga
ko'paytiradi. Protsessor haqiqatan 4 barobar sekinlashtirilganda (bittadan o'lchov) farq yo'q: 848 → 843 ms, fon 30 kadrda
ravon. Demak bosh sahifada TBT **yaxshilanmagan**.

## 3. Tekshiruvlar

| Tekshiruv | Natija |
| --- | --- |
| Web / API / mobil / i18n unit testlari | 435 / 642 / 649 / 54 — hammasi o'tdi |
| SEO brauzer testlari (404, canonical, hreflang, 4 til, JSON-LD = H1, OG) | 15 / 15 |
| Qulaylik (axe, mehmon va kirgan, 1440 va 390 px) | o'tdi |
| Oynalar qo'lda ssenariy bilan (qidiruv, menyu, navbat, to'liq pleyer, izohlar, to'lqin sozlamasi) | o'tdi |
| Typecheck, lint; web, admin, studio yig'ilishi | o'tdi |
| Statik sitemap: 50 manzil (200, canonical, 5 hreflang, tavsif) | xato yo'q |
| Jonli API ma'lumotida 23 sahifa (mahalliy server) | 200; bo'sh 14 janr `noindex` |

## 4. AI va qidiruv botlari

Jonli saytda hammasi 200 oldi (User-Agent bilan so'rov; botlarning haqiqiy IP'sidan emas):

| Vazifa | Botlar | Hozirgi siyosat |
| --- | --- | --- |
| Qidiruv va javobda havola | Googlebot (Gemini javoblari ham), Bingbot (Copilot), OAI-SearchBot, Claude-SearchBot, PerplexityBot | ruxsat |
| Model o'qitish | GPTBot, ClaudeBot | ruxsat |

O'qituvchi botlarni yopish qidiruvdagi ko'rinishga ta'sir qilmasligi e'lon qilingan, ammo qo'shiq matnlari huquqi masalasi bor —
**bu egasining qarori**, shuning uchun `robots.txt` o'zgartirilmadi. **llms.txt qo'shilmadi**: yirik tizimlar undan
foydalanishini tasdiqlamagan, sitemap va tayyor HTML shu vazifani bajaradi.

## 5. Qolgan muammolar

- Trek LCP'si 3,3 s, maqsad 2,5 s (alohida o'lchovlarda 2,2–3,3 s).
- Bosh sahifa TBT'si yuqori: asosiy ish — sahifaning React'da jonlanishi.
- 404 sahifasining matnini brauzer chizadi (HTML'da faqat sarlavha, `noindex` va status) — Next.js cheklovi.
- Oddiy brauzerda metateglar `<body>` da keladi; ro'yxatdagi robotlarga (Google, Bing, AI, messenjerlar) — `<head>` da.
- Yo'q foydalanuvchi va "Erta tinglash" manzillari 200 qaytaradi, lekin `noindex`.
- Katalog kichik, hech bir jonli qo'shiqda matn topilmadi (tekshirilgan qo'shiqda `hasLyrics: false`).

## 6. Bajarilmagan tekshiruvlar

Haqiqiy telefon; INP; Google Rich Results va Search Console; Telegram, Facebook, WhatsApp, X'dagi haqiqiy
ko'rinish; to'liq API e2e (CI'da ishlaydi).
AI yoki Google'dagi ko'rinish o'lchanmagan va kafolatlanmaydi.

## 7. Chiqarish uchun

1. Pull request, CI yashil, egasi birlashtiradi. Ma'lumotlar bazasi migratsiyasi va yangi majburiy sozlama yo'q.
2. Google Search Console, Bing, Yandex'da tasdiqlash; `https://zornavo.com/sitemap.xml` yuborish.
3. Cloudflare: `cdn.zornavo.com/img/*` uchun Cache Rule (hozir `DYNAMIC`, ya'ni keshlanmayapti).
4. Chiqqach: 404 statuslar, sitemap va Lighthouse jonli saytda qayta o'lchanadi.

## 8. Jonli saytda tekshirildi (chiqarilgandan keyin)

- Yo'q trek, albom, artist, pleylist, janr, klip — 404. Sitemap: 5 fayl, 58 manzil, hammasi 200, canonical va hreflang xatosiz.
- Brauzerda (390 va 1440 px) bosh, trek, artist, albom, 404 sahifalari va bosh sahifadan artistga o'tish — xatosiz.
- Lighthouse, bosh sahifa, 2 marta: performance 53–54, LCP 4,2–4,4 s, TBT 2,7–3,7 s (GPU'siz sinov mashinasi, WebGL fon
  protsessorda chiziladi). Laboratoriyadagi 1,4 s jonli saytda **tasdiqlanmadi**.
- Trek uchun jonli Lighthouse yaroqsiz: sinov muhiti proksisi URL'dagi qavslarni o'zgartirib, sahifa skriptiga 404 oldi
  (begona saytda ham takrorlandi). Uni PageSpeed Insights bilan o'lchash kerak.
