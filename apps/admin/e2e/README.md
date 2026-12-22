# Admin panel e2e (Playwright, real API)

Testlar haqiqiy API va test bazasiga qarshi ishlaydi (mock emas). Kerak: PostgreSQL + Redis (test DB), Chromium.

```bash
# 1) API: test bazasini migratsiya qilish va seed bilan ishga tushirish (bazani TOZALAYDI — faqat *_test bazada ishlaydi)
cd apps/api
export TEST_DATABASE_URL=postgresql://zornavo:zornavo@localhost:5432/zornavo_test?schema=public TEST_REDIS_URL=redis://localhost:6379/15
node -r ts-node/register/transpile-only -r ./test/setup-env.ts test/global-setup.ts
UI_E2E_STATE=/tmp/zv-ui-e2e.json API_PORT=4105 CORS_ORIGINS=http://localhost:3105 \
  node -r ts-node/register/transpile-only -r ./test/setup-env.ts test/ui-e2e-server.ts &

# 2) Admin: production build, real rejim
cd ../admin && pnpm build && API_URL=http://localhost:4105 USE_MOCKS=false npx next start -p 3105 &

# 3) Testlar (har yugurishdan oldin API'ni qayta ishga tushiring — holat o'zgaradi)
UI_E2E_STATE=/tmp/zv-ui-e2e.json E2E_SHOTS_DIR=/tmp/shots pnpm e2e
```

- `royalty.spec.ts` — hisob (preview) → tasdiq so'rovi → so'rovchi o'zi tasdiqlay olmaydi → ikkinchi admin tasdiqlaydi.
- `settings-approval.spec.ts` — sezgir sozlama (platforma ulushi) to'rt ko'z orqali; step-up TOTP bilan.
- `smoke-pages.spec.ts` — W5 sahifalari 1440 va 390 px'da xatosiz ochiladi, gorizontal overflow yo'q.

TOTP kodlari seed sirlaridan hisoblanadi; API bir qadamni qayta ishlatishni rad etgani uchun yordamchi kerak bo'lsa keyingi 30 s oynani kutadi.
