# SEO: nima qilindi

Tegishli kod: `apps/web/src/lib/{metadata,sitemap,seo,structured-data}.ts`, `apps/web/src/lib/ssr/`,
`apps/web/src/components/seo/`, `apps/api/src/catalog/sitemap.*`.

## Serverda tayyor kontent

- Mehmon va robotga trek, albom, artist, pleylist, janr, kayfiyat, klip, bosh sahifa, chart va janrlar ro'yxati
  HTML'da tayyor keladi (`EntityPage`, `ListPage`). Ma'lumot shu ko'rinishning o'z `useQuery` keshiga joylanadi —
  sahifa kodi va ko'rinishi o'zgarmagan.
- Kirgan foydalanuvchiga eski tartib: ma'lumot brauzerda o'z sessiyasi bilan olinadi (yoqtirganlar, 18+ filtri, yopiq
  pleylist server keshiga tushmaydi).
- Server keshi: topildi 30 s, topilmadi 10 s, xato 3 s, ko'pi bilan 500 yozuv. API 2,5 s ichida javob bermasa sahifa
  avvalgidek brauzerda yuklanadi.

## Metama'lumot

| Sahifa | Sarlavha | Tavsif manbai | OG turi |
| --- | --- | --- | --- |
| Trek | Nomi — artistlar | nom, artist, janr, davomiylik, yil | `music.song` |
| Albom | Nomi — artistlar | nom, artist, qo'shiqlar soni, yil | `music.album` |
| Artist | Ism | bio, bo'lmasa shablon | `profile` |
| Pleylist | Nomi | tavsifi, bo'lmasa shablon | `music.playlist` |
| Klip | Nomi — artistlar | tavsifi, bo'lmasa shablon | `video.other` |
| Janr, kayfiyat, chart, janrlar, premium | O'z nomi | o'z matni | `website` |

- Matnlar 4 tilda: `components/seo/messages/*.json` (faqat serverda, brauzerga yuborilmaydi). Tavsif 160 belgidan
  oshmaydi. Kalit so'z tiqishtirilmagan.
- Canonical doim obyektning yagona manzili (UUID, klipda slug), slug orqali ochilsa ham. Hreflang avvalgidek 4 til +
  `x-default`.
- Kvadrat muqova — `summary` karta, brend rasmi (1200×630) — `summary_large_image`. Rasmga `alt` berilgan.
- Robotlarga metama'lumot `<head>` ichida beriladi (`next.config.ts` → `htmlLimitedBots`).

## Indekslash siyosati

| Sahifa | Qoida |
| --- | --- |
| Katalog, chart, janrlar, premium, huquqiy | indekslanadi |
| `/search` | `noindex, follow` |
| `/u/*`, `/user/*` (odamlar profili) | `noindex, follow` |
| Bo'sh janr, kayfiyat, albom, artist, pleylist | `noindex, follow`; qo'shiq qo'shilsa o'zi indekslanadi |
| Topilmagan trek/albom/artist | `noindex` |
| Kutubxona, sozlamalar, hisob | avvalgidek `robots.txt` va `noindex` |

**Cheklov — 404 status.** Noma'lum `/track/<id>` "Bunday sahifa yoʻq" va `noindex` beradi, lekin HTTP status 200: Next.js
yuklanish ekrani (`loading.tsx`) sahifadan oldin yuboriladi va status shu paytda ketib bo'ladi. Uni 404 qilish uchun
yuklanish ekranini olib tashlash yoki barcha sahifa papkalarini qayta joylash kerak; birinchisi sahifalar orasida
"qotish"ni qaytaradi. `noindex` sahifani indeksdan chiqarish uchun yetarli. Noma'lum **yo'llar** (`/abc`) 404 beradi.

## Sitemap

- `/sitemap.xml` — indeks. `/sitemaps/pages.xml` — statik sahifalar, 5 tadan hreflang bilan.
  `/sitemaps/<tur>-<n>.xml` — katalog, faylda 10 000 tagacha manzil va `lastmod`.
- Faqat mehmon ko'ra oladigan, bo'sh bo'lmagan sahifalar. Olib tashlangan reliz keyingi yangilanishda chiqib ketadi.
- Sayt "faqat akkaunt bilan" rejimida bo'lsa faqat huquqiy sahifalar qoladi. API ishlamasa fayl 503 beradi (bo'sh
  ro'yxat emas).

## Structured data

Bosh sahifa: `Organization`, `WebSite`. Trek: `MusicRecording`. Albom: `MusicAlbum`. Artist: `MusicGroup`. Pleylist:
`MusicPlaylist`. Hammasida `BreadcrumbList`. Faqat sahifada ko'rinadigan haqiqiy ma'lumot; reyting, narx, sharh yo'q.
Google musiqa turlari uchun maxsus natija ko'rinishini va'da qilmaydi.

## Qidiruv tizimlarini ulash (egasi bajaradi)

1. Google Search Console, Bing Webmaster, Yandex Webmaster'da `zornavo.com` ni qo'shing, "meta teg" usulini tanlang.
2. Tegning `content` qiymatini server muhitiga yozing: `GOOGLE_SITE_VERIFICATION`, `BING_SITE_VERIFICATION`,
   `YANDEX_SITE_VERIFICATION`. Bo'sh bo'lsa teg chiqmaydi. (Google va Yandex'da DNS usuli ham bor — kod kerak emas.)
3. `https://zornavo.com/sitemap.xml` ni yuboring.

Analitika (GA4, GTM) ulanmagan: sayt "faqat zarur cookie'lar" deb e'lon qilgan. Yoqish uchun rozilik oynasi, maxfiylik
siyosati va CSP o'zgarishi hamda GA4 identifikatori kerak.
