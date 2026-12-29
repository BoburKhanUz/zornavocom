# Veb-sayt auditi — zornavo.com

Sana: 2026-12-29. Doira: `apps/web` (tinglovchi sayti) va uni ta'minlaydigan ommaviy API. Admin va studio panellari
yopiq (`noindex`), shuning uchun SEO doirasiga kirmaydi.

**Usul.** Kod o'qildi; jonli sayt Googlebot user-agent bilan so'raldi; Lighthouse 12 (mobil profil, konteynerdagi
Chromium) bosh sahifa va trek sahifasida bir martadan ishga tushirildi; `pnpm audit --prod` bajarildi. Lighthouse —
**laboratoriya** o'lchovi; haqiqiy foydalanuvchilar ma'lumoti (CrUX, Search Console) hali yo'q.

## 1. Allaqachon yaxshi ishlayotgan qismlar (o'zgartirilmaydi)

| Yo'nalish | Holat |
| --- | --- |
| Ko'p tillilik | 4 til + `x-default` hreflang, har tilga `?lang=` manzili, o'z-o'ziga canonical |
| Redirectlar | http→https 308, www→apex 301, oxirgi `/` 308 |
| 404 | Mavjud bo'lmagan **yo'l** uchun maxsus sahifa, 404 status va `noindex` |
| Xavfsizlik | CSP (nonce + strict-dynamic), HSTS preload, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy, COOP; `.env`, `.git` → 404 |
| Botlar | Google, Bing, Yandex, Telegram, Facebook, GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot — hammasi 200 |
| Accessibility | Lighthouse 100 (avtomatik tekshiruv; qo'lda tekshiruv o'rnini bosmaydi) |
| OG rasm | 1200×630 brend rasmi bor (`opengraph-image.png`) |
| Statik fayllar | `immutable`, Cloudflare HIT |

## 2. Muammolar

| # | Daraja | Muammo | Dalil | Yechim | Fayllar | Kutilgan ta'sir |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **Critical** | Trek, artist, albom, janr, pleylist, bosh sahifa va chart matni serverda chiqmaydi: HTML'da faqat skelet | Trek sahifasi HTML'ida H1 yo'q, trek/artist/albomga havola 0 ta | Mehmon uchun ma'lumot serverda olinib, TanStack Query'ga beriladi | `(main)/*/page.tsx`, yangi `lib/ssr/*` | JS bajarmaydigan botlar (AI, ijtimoiy tarmoq) matnni ko'radi; Google'da indekslash osonlashadi |
| 2 | **Critical** | Katalog sitemap'da yo'q | `sitemap.xml`: 11 statik sahifa, 0 trek | Ommaviy keshlangan API + sitemap indeks | `sitemap.ts`, `apps/api/src/catalog` | Qo'shiqlar topiladi |
| 3 | **High** | Soft 404: mavjud bo'lmagan trek/artist 200 va bosh sahifa sarlavhasi bilan qaytadi | `/track/<noma'lum>` → 200, `index` | `notFound()` | `lib/metadata.ts`, sahifalar | Bo'sh sahifalar indeksga tushmaydi |
| 4 | **High** | Butun kontent JS yuklanguncha `opacity: 0`; muqova `onLoad` gacha ko'rinmas | `template.tsx`, `detail-hero.tsx`, `cover-image.tsx`; trek LCP 7,4 s | Birinchi ochilishda animatsiya yo'q, ustuvor rasm darhol ko'rinadi | shu fayllar | LCP pasayadi |
| 5 | **High** | Bitta kontent — ikki manzil: UUID va slug, har biri o'ziga canonical | `entityMetadata` canonical'i URL'dagi qiymatdan | Canonical doim obyekt manzili | `lib/metadata.ts` | Dublikat yo'qoladi |
| 6 | **High** | Trek/albom/janr uchun tavsif yo'q; `/`, `/charts`, `/genres`, `/search`, `/premium` bitta tavsifga ega, OG sarlavhasi bosh sahifaniki | HTML | Har sahifaga 4 tilda o'z tavsifi va OG | `lib/metadata.ts`, sahifalar | Qidiruv va ulashishda to'g'ri ko'rinish |
| 7 | **High** | SSR so'rovlari API limitiga urilishi mumkin: hamma server so'rovi bitta IP'dan, limit 120/daqiqa/marshrut | `app.module.ts`, `app-throttler.guard.ts` (koddan aniqlangan, jonli saytda kuzatilmagan) | Qisqa server keshi + ichki tarmoq uchun alohida yuqori limit | `app-throttler.guard.ts`, `lib/ssr` | Bot to'lqinida sahifalar bo'sh qolmaydi |
| 8 | Medium | Structured data yo'q | 0 ta JSON-LD | Organization, WebSite, MusicRecording, MusicAlbum, MusicGroup, MusicPlaylist, BreadcrumbList | yangi `lib/structured-data.ts` | Mashina uchun aniq bog'lanish |
| 9 | Medium | Logotip SVG'si HTML'ga ikki marta to'liq yoziladi | 129 KB HTML'ning 79 KB'i — logotip | Statik SVG fayl | `components/ui/logo.tsx` | HTML yengil |
| 10 | Medium | Muqova doim 640 px JPEG, 162 px joyga ham | Lighthouse: 256 KB ortiqcha; CDN'da 64/300/640/1200 WebP tayyor turibdi | `srcset` + WebP | `cover-image.tsx` | Trafik kamayadi |
| 11 | Medium | Bosh sahifa H1'i "Xayrli tong", ma'nosi yo'q | HTML | Ekran o'quvchi uchun H1, salomlashuv ko'rinishi o'zgarmaydi | `home-view.tsx`, `oqim-hero.tsx` | Sarlavha tartibi |
| 12 | Medium | `/search` sitemap'da va indeksda | `lib/seo.ts` | `noindex, follow` | `search/page.tsx` | Ichki qidiruv natijasi indekslanmaydi |
| 13 | Medium | Foydalanuvchi profillari (`/u/*`, `/user/*`) indekslanadi, sarlavhasi umumiy | metadata yo'q | `noindex` (shaxsiy ma'lumot) | sahifalar | Maxfiylik |
| 14 | Medium | Telegram rasmi: kvadrat muqova keng karta deb e'lon qilingan | `summary_large_image` | Kvadrat → `summary`, o'lcham va alt | `lib/metadata.ts` | Kesilmagan rasm |
| 15 | Medium | Bosh sahifa mobil TBT 6,8 s | Lighthouse: 21 s "Other" — WebGL osmon, sinov mashinasida GPU yo'q (dasturiy chizish) | Kadr chastotasini 30 ga cheklash, animatsiyani bo'sh vaqtda boshlash | `oqim-sky.tsx` | Kuchsiz telefonda yuk kamayadi |
| 16 | Low | `/premium` sarlavhasida brend ikki marta | "ZoʻrNavo Premium — ZoʻrNavo" | `title.absolute` | `(billing)/premium` | Sarlavha toza |
| 17 | Low | Barcha i18n matnlari har sahifada (~89 KB, siqilganda ancha kam) | inline skript | Hozircha qoldirildi: bo'lib yuborish yo'q kalit xatosi xavfini beradi | `app/layout.tsx` | — |
| 18 | Low | CDN rasmlari `cf-cache-status: DYNAMIC` | `curl -I` | Cloudflare'da Cache Rule (hisob egasi) | — | Rasm tezroq |
| 19 | Low | `pnpm audit`: 7 ta (2 high) | Hammasi `node-forge`, `expo → @expo/cli` orqali | Saytga kirmaydi (mobil yig'ish vositasi); Expo yangilanishini kutish | `apps/mobile` | — |
| 20 | Low | Qidiruv tizimlari tasdig'i uchun joy yo'q | — | Env orqali `GOOGLE/BING/YANDEX` tasdiq teglari | `app/layout.tsx` | Search Console ulash |

## 3. Boshlang'ich o'lchovlar (jonli sayt, 2026-12-29, mobil Lighthouse, 1 marta)

| Ko'rsatkich | Bosh sahifa | Trek | Maqsad |
| --- | --- | --- | --- |
| Performance | 38 | 45 | — |
| Accessibility / Best practices / SEO | 100 / 93 / 92 | 100 / 93 / 92 | — |
| FCP | 2,1 s | 1,5 s | — |
| **LCP** | **5,4 s** | **7,4 s** | ≤ 2,5 s |
| **TBT** (INP o'rnida, laboratoriya) | 6 830 ms | 1 280 ms | — |
| **CLS** | 0,001 | 0,05 | ≤ 0,1 |

INP faqat haqiqiy foydalanuvchida o'lchanadi — hozir ma'lumot yo'q.

## 4. Reja (ustuvorlik bo'yicha)

1. Serverda kontent, yo'q obyekt sahifasi, canonical, tavsif/OG (1, 3, 5, 6, 14, 16).
2. Katalog sitemap'i va API limiti (2, 7).
3. LCP: animatsiya, rasm, logotip (4, 9, 10, 15).
4. Structured data, H1, `noindex` siyosati, tasdiq teglari (8, 11, 12, 13, 20).
5. Test, o'lchov, hisobotlar.

## 5. Ataylab qilinmaydi

- **Article, Product, FAQPage, sharh/reyting sxemasi** — saytda maqola, mahsulot, savol-javob va reyting yo'q.
- **VideoObject** — klipni ko'rish uchun akkaunt kerak; Google videoni ko'ra olmaydi.
- **LocalBusiness** — jismoniy xizmat nuqtasi yo'q.
- **Ko'rinadigan breadcrumb** — artist va albom havolasi sahifa boshida bor; dizayn o'zgarmaydi.
- **GA4 / GTM** — sayt hozir "faqat zarur cookie'lar" deb e'lon qilgan. Analitika rozilik oynasi va maxfiylik
  siyosati o'zgarishini talab qiladi: bu egasining qarori.

## 6. Oldin va keyin

"Keyin" — ishlab chiqarish yig'masi, lokal ishga tushirilgan. Jonli saytga hali chiqarilmagan.

| # | Oldin | Keyin | Holat |
| --- | --- | --- | --- |
| 1 | Trek HTML'ida H1 va havola yo'q | H1, artist/albom havolasi, trek ro'yxati HTML'da | Tuzatildi (jonli API ma'lumoti bilan ham tekshirildi) |
| 2 | 11 statik sahifa | Sitemap indeksi: statik sahifalar + trek, albom, artist, pleylist, janr, klip fayllari | Tuzatildi |
| 3 | 200, `index`, bosh sahifa sarlavhasi | "Bunday sahifa yoʻq" va `noindex` | **Qisman**: HTTP status 200 bo'lib qoladi (sababi `SEO_IMPLEMENTATION.md` da) |
| 4 | Kontent `opacity: 0` | Birinchi ochilishda darhol ko'rinadi | Tuzatildi |
| 5 | UUID va slug — ikki canonical | Bitta canonical | Tuzatildi |
| 6 | Umumiy tavsif | Har sahifaga o'z tavsifi, 4 tilda | Tuzatildi |
| 7 | 120/daqiqa hamma uchun | Ichki o'qish uchun 25 barobar limit + 30 s kesh | Tuzatildi (jonli yuk ostida sinalmagan) |
| 8 | JSON-LD yo'q | 6 tur + breadcrumb | Tuzatildi |
| 9 | Trek HTML'i 293 KB | 202 KB | Tuzatildi |
| 10 | Faqat 640 px JPEG | 300/640 WebP `srcset`, xatoda asl rasm | Tuzatildi |
| 11–14, 16, 20 | — | Rejadagidek | Tuzatildi |
| 15 | TBT 2 536 ms | 1 372 ms (bir xil mashina) | Yaxshilandi, hali yuqori |
| — | Trek CLS 0,128 (yuklanish ekrani ostidagi footer sakrardi; auditda topilmagan edi) | 0,001 | Tuzatildi |
| 17–19 | — | O'zgarmadi | Qoldirildi |
