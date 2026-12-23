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

## Pul va xavfsizlik oqimlari (`money-security.spec.ts`)

S3 kerak emas (faqat API + Postgres + Redis). Urug' (`studio-browser-seed.ts`) quyidagi foydalanuvchilarni yaratadi:

| Telefon | Kim | Oqim |
| --- | --- | --- |
| `901110004` | Malika | tarqatish shartnomasi: oxirigacha o'qish → rozilik → SMS kod → imzolandi |
| `901110005` | Bekzod | 2FA yoqish (kalit bo'yicha TOTP) → zaxira kodlar → qayta kirishda TOTP bosqichi |
| `901110006` | Dilnoza | rekvizitlar (step-up SMS, tarjima qilingan validatsiya kodlari) → chiqarib olish so'rovi (balans 500 000 so'm, minimal summa `settings`dan) |

Bir testda bir nechta SMS (kirish + step-up) yuboriladi, API esa OTP so'rovini daqiqasiga 1 ta bilan cheklaydi. Shuning uchun
`STUDIO_E2E_OTP_RESET_CMD` kerak: u faqat `rl:otp:*` kalitlarini o'chiradi, sessiyalarga tegmaydi.

To'lov so'rovi faqat admin tasdiqlagan rekvizitga yuboriladi (`PAYOUT_ACCOUNT_NOT_VERIFIED`). Test avval "tekshirilmoqda"
blokini (sabab + CTA) tekshiradi, so'ng admin tasdig'i o'rniga `STUDIO_E2E_VERIFY_PAYOUT_CMD` ni ishga tushiradi.

```bash
STUDIO_E2E_BASE_URL=http://localhost:3001 STUDIO_E2E_API_LOG=/tmp/api.log \
STUDIO_E2E_VERIFY_PAYOUT_CMD="psql \"\$DATABASE_URL\" -c \"update payout_accounts set status='verified', verified_at=now() where status='pending_verification'\"" \
STUDIO_E2E_RESET_CMD="redis-cli -n 14 flushdb" \
STUDIO_E2E_OTP_RESET_CMD="redis-cli -n 14 --scan --pattern 'rl:otp:*' | xargs -r redis-cli -n 14 del" \
pnpm test:e2e e2e/money-security.spec.ts
```

Har bir yugurishdan oldin urug'ni qayta ishga tushiring: shartnoma imzolangan va 2FA yoqilgan holatda qoladi.
