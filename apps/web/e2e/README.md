# Web e2e (haqiqiy API bilan)

`listener-flow.spec.ts`: ro'yxatdan o'tish → email tasdiqlash (havola dev mailer logidan) → kirish →
bosh sahifa (seed ma'lumotlari) → trekni tinglash (`/tracks/:id/stream`) → layk → Sevimlilar.

## Ishga tushirish

```bash
# 1. PostgreSQL + Redis (infra/dev/docker-compose.yml), migratsiya va seed
pnpm --filter @zornavo/api prisma:deploy && pnpm --filter @zornavo/api prisma:seed
# 2. API: MAIL_TRANSPORT=console, CORS_ORIGINS=<web manzili>, logi faylga
MAIL_TRANSPORT=console CORS_ORIGINS=http://localhost:3000 pnpm --filter @zornavo/api dev > /tmp/api.log 2>&1 &
# 3. Web haqiqiy API bilan
NEXT_PUBLIC_USE_MOCKS=false NEXT_PUBLIC_API_URL=http://localhost:4000 pnpm --filter @zornavo/web dev &
# 4. Test
E2E_API_LOG=/tmp/api.log E2E_API_URL=http://localhost:4000 pnpm --filter @zornavo/web e2e
```

O'zgaruvchilar: `E2E_WEB_URL` (standart `http://localhost:3000`), `E2E_API_URL`, `E2E_API_LOG` (majburiy),
`E2E_REQUIRE_AUDIO=1` — stream 200 bo'lishini talab qiladi (seed'da audio fayllar yo'q bo'lsa API
`404 AUDIO_NOT_READY` qaytaradi; standart rejimda bu holat izoh sifatida qayd etiladi), `E2E_DEBUG=1` — so'rovlar logi.

## A11y tekshiruvi (`e2e-a11y/`, mock rejim)

API kerak emas: web mock rejimda ishga tushiriladi va asosiy sahifalar (mehmon va kirgan holatda, 1440 va 390 kenglik,
kontekst menyu, qidiruv palitrasi, navbat, to'liq ekran pleyer) tekshiriladi:

- brauzer konsolida xato/ogohlantirish yo'q (React DOM ogohlantirishlari faqat `next dev` da chiqadi);
- interaktiv element ichida interaktiv element yo'q (`button>button`, `a>button` — DOM bo'yicha);
- axe-core (WCAG 2.1 A/AA) `serious`/`critical` buzilishlari yo'q.

```bash
# dev (React ogohlantirishlari bilan; ~3 GB xotira):
NEXT_PUBLIC_USE_MOCKS=true pnpm --filter @zornavo/web exec next dev -p 3000
# yoki production build (kam xotira):
ALLOW_MOCKS_IN_PROD=true NEXT_PUBLIC_USE_MOCKS=true pnpm --filter @zornavo/web exec next build
ALLOW_MOCKS_IN_PROD=true pnpm --filter @zornavo/web exec next start -p 3000

A11Y_WEB_URL=http://localhost:3000 A11Y_SHOTS=/tmp/a11y pnpm --filter @zornavo/web e2e:a11y
```
