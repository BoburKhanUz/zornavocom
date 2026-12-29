# Bajarilgan ishlar hisoboti

Sana: 2026-12-29. Kod `claude/pensive-pasteur-nvbqjl` shoxida; jonli saytga **chiqarilmagan**.
Yangi kutubxona qo'shilmagan. Ma'lumotlar bazasi, to'lov, kirish va huquq mantig'i o'zgarmagan.

## Asosiy o'zgarishlar

1. Mehmon va robotlar uchun sahifalar serverda tayyor HTML bilan chiqadi.
2. Har sahifaga o'z sarlavhasi, tavsifi, ulashish rasmi; bitta canonical; indekslash qoidalari.
3. Katalog sitemap'i: yangi ommaviy `GET /sitemap`, `GET /sitemap/:type` va saytda sitemap indeksi.
4. JSON-LD.
5. Tezlik: birinchi chizilish, rasmlar, logotip, fon animatsiyasi, sahifa siljishi.
6. API limiti: ichki tarmoqdan kelgan, cookie va proksi sarlavhasi yo'q o'qish so'rovlari uchun 25 barobar yuqori.
7. Kirish oynasi sessiya tiklanib bo'lguncha kutadi (kirgan odamga xato chiqmasligi uchun).

## Testlar

| Tekshiruv | Natija |
| --- | --- |
| Butun repo typecheck, lint | o'tdi |
| Web unit | 433/433 |
| API unit | 642/642 |
| API e2e: sitemap | 3/3 |
| i18n vositalari | 54/54 |
| SEO brauzer testi (xom HTML, hreflang, JSON-LD, sitemap, gidratsiya) | 12/12 |
| Accessibility (axe, 1440 va 390 px, mehmon va kirgan) | o'tdi, jiddiy xato 0 |
| Ishlab chiqarish yig'masi | o'tdi |
| Jonli ommaviy API ma'lumoti bilan lokal ko'rish (bosh sahifa, chart, janr, albom, artist, trek) | ishladi |
| Lighthouse | `PERFORMANCE_REPORT.md`; robot user-agent'ida SEO 100, accessibility 100, best practices 96 |

A11y testiga ikki o'zgarish kiritildi: GPU'siz mashinadagi WebGL xabari hisobga olinmaydi va qidiruv oynasi sahifa
interaktiv bo'lguncha kutiladi. Demo rejimi endi haqiqiy API kabi sessiya belgisini qo'yadi.

**Bajarilmagan:** API e2e to'liq to'plami (CI'da ishlaydi), jonli serverda o'lchov, haqiqiy telefon, Telegram/Facebook/WhatsApp'da haqiqiy ulashish
ko'rinishi, Search Console va Rich Results tekshiruvi, haqiqiy foydalanuvchi LCP/INP ma'lumoti, qo'lda ekran o'quvchi sinovi.

## Qolgan ishlar

| Ish | Kim |
| --- | --- |
| Search Console, Bing, Yandex'da saytni tasdiqlash va sitemap yuborish | egasi |
| Cloudflare'da rasm uchun Cache Rule | egasi |
| GA4 kerakmi — rozilik oynasi bilan | egasi qaror qiladi |
| JavaScript hajmini kamaytirish (LCP uchun) | keyingi ish |
| Topilmagan obyektga HTTP 404 status | keyingi ish, `SEO_IMPLEMENTATION.md` da sababi |
| `node-forge` ogohlantirishlari (Expo vositasi, saytga kirmaydi) | Expo yangilanganda |

## O'zgargan fayllar

| Fayl | |
| --- | --- |
| `.env.example` | o'zgardi |
| `apps/api/src/catalog/catalog.module.ts` | o'zgardi |
| `apps/api/src/catalog/sitemap.controller.ts` | qo'shildi |
| `apps/api/src/catalog/sitemap.service.ts` | qo'shildi |
| `apps/api/src/common/guards/app-throttler.guard.spec.ts` | qo'shildi |
| `apps/api/src/common/guards/app-throttler.guard.ts` | o'zgardi |
| `apps/api/test/sitemap.e2e-spec.ts` | qo'shildi |
| `apps/web/e2e-a11y/a11y.spec.ts` | o'zgardi |
| `apps/web/e2e-seo/raw-html.spec.ts` | qo'shildi |
| `apps/web/next.config.ts` | o'zgardi |
| `apps/web/public/brand/logo-mark.svg` | qo'shildi |
| `apps/web/src/app/(billing)/premium/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/album/[id]/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/artist/[id]/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/charts/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/genre/[id]/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/genres/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/loading.tsx` | o'zgardi |
| `apps/web/src/app/(main)/mood/[id]/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/not-found.tsx` | qo'shildi |
| `apps/web/src/app/(main)/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/playlist/[id]/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/search/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/template.tsx` | o'zgardi |
| `apps/web/src/app/(main)/track/[id]/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/u/[username]/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/user/[id]/page.tsx` | o'zgardi |
| `apps/web/src/app/(main)/video/[id]/page.tsx` | o'zgardi |
| `apps/web/src/app/layout.tsx` | o'zgardi |
| `apps/web/src/app/seo-routes.test.ts` | o'zgardi |
| `apps/web/src/app/sitemap.ts` | o'chirildi |
| `apps/web/src/app/sitemap.xml/route.ts` | qo'shildi |
| `apps/web/src/app/sitemaps/[name]/route.ts` | qo'shildi |
| `apps/web/src/components/auth/login-modal.tsx` | o'zgardi |
| `apps/web/src/components/detail/detail-hero.tsx` | o'zgardi |
| `apps/web/src/components/oqim/oqim-hero.tsx` | o'zgardi |
| `apps/web/src/components/oqim/sky/cover-palette.ts` | o'zgardi |
| `apps/web/src/components/oqim/sky/oqim-sky.tsx` | o'zgardi |
| `apps/web/src/components/seo/entity-page.tsx` | qo'shildi |
| `apps/web/src/components/seo/hydrated-data.tsx` | qo'shildi |
| `apps/web/src/components/seo/i18n.ts` | qo'shildi |
| `apps/web/src/components/seo/json-ld.tsx` | qo'shildi |
| `apps/web/src/components/seo/list-page.tsx` | qo'shildi |
| `apps/web/src/components/seo/messages/en.json` | qo'shildi |
| `apps/web/src/components/seo/messages/ru.json` | qo'shildi |
| `apps/web/src/components/seo/messages/uz-Cyrl.json` | qo'shildi |
| `apps/web/src/components/seo/messages/uz-Latn.json` | qo'shildi |
| `apps/web/src/components/ui/cover-image.tsx` | o'zgardi |
| `apps/web/src/components/ui/logo.test.ts` | o'zgardi |
| `apps/web/src/components/ui/logo.tsx` | o'zgardi |
| `apps/web/src/components/views/home-view.tsx` | o'zgardi |
| `apps/web/src/hooks/use-client-navigation.ts` | qo'shildi |
| `apps/web/src/hooks/use-dominant-color.ts` | o'zgardi |
| `apps/web/src/lib/api/http-ssr.test.ts` | qo'shildi |
| `apps/web/src/lib/api/http.ts` | o'zgardi |
| `apps/web/src/lib/api/mock/index.ts` | o'zgardi |
| `apps/web/src/lib/guest-access.ts` | o'zgardi |
| `apps/web/src/lib/metadata.test.ts` | o'zgardi |
| `apps/web/src/lib/metadata.ts` | o'zgardi |
| `apps/web/src/lib/seo.ts` | o'zgardi |
| `apps/web/src/lib/sitemap.ts` | qo'shildi |
| `apps/web/src/lib/ssr/loaders.ts` | qo'shildi |
| `apps/web/src/lib/ssr/server-api.ts` | qo'shildi |
| `apps/web/src/lib/ssr/ssr-cache.ts` | qo'shildi |
| `apps/web/src/lib/structured-data.test.ts` | qo'shildi |
| `apps/web/src/lib/structured-data.ts` | qo'shildi |
| `apps/web/src/lib/utils/cover-variants.ts` | qo'shildi |
| `apps/web/src/middleware.ts` | o'zgardi |
| `infra/prod/.env.prod.example` | o'zgardi |
| `infra/prod/docker-compose.yml` | o'zgardi |
| `packages/shared/src/contracts/sitemap.ts` | qo'shildi |
| `packages/shared/src/index.ts` | o'zgardi |
| `docs/seo/*.md` | qo'shildi |
