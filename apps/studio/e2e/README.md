# Studio brauzer e2e (haqiqiy API)

Mock emas: lokal API + Postgres + Redis + S3-mos xotira (MinIO yoki moto) bilan ishlaydi.

1. Test bazasi va urug': `cd apps/api && DATABASE_URL=postgresql://…/zornavo_e2e npx ts-node --transpile-only test/studio-browser-seed.ts`
   (avval `prisma migrate deploy`).
2. S3: `zornavo-originals`, `zornavo-uploads`, `zornavo-media`, `zornavo-private` bucket'lari; CORS — `http://localhost:3001` uchun
   `PUT/GET/HEAD`, `ExposeHeaders: ETag` (multipart uchun shart).
3. API: `SMS_PROVIDERS=mock`, `CORS_ORIGINS=http://localhost:3001`, `S3_ENDPOINT=…`, logni faylga yozing:
   `node dist/main.js > /tmp/api.log`.
4. Studio: `pnpm build && API_URL=http://localhost:4000 STUDIO_UPLOAD_ORIGINS=<S3 origin> pnpm start`.
5. `STUDIO_E2E_API_LOG=/tmp/api.log STUDIO_E2E_RESET_CMD="redis-cli -n 14 flushdb" pnpm test:e2e` (skrinshotlar: `STUDIO_E2E_SHOTS=<papka>`).

OTP mock provayder logidan o'qiladi (`[MOCK SMS] … 123456`), shuning uchun testlar ketma-ket (workers: 1).
