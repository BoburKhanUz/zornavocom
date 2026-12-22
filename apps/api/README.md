# @zornavo/api

NestJS 11 (Fastify 5) + Prisma 6 + PostgreSQL 16 + Redis. Baza: [`docs/DB.md`](../../docs/DB.md),
xavfsizlik: [`docs/SECURITY.md`](../../docs/SECURITY.md).

## Ishga tushirish (lokal)

```bash
cp ../../.env.example .env            # yoki ildizdagi .env
pnpm install
pnpm --filter @zornavo/shared build
pnpm prisma:migrate                    # prisma migrate dev
pnpm prisma:seed                       # janrlar, sozlamalar, tariflar, super admin, demo katalog (SEED_DEMO)
pnpm dev                               # http://localhost:4000, Swagger: /docs
```

| Skript | Nima |
| --- | --- |
| `build`, `start`, `dev` | Kompilyatsiya / ishga tushirish |
| `typecheck`, `lint` | `tsc --noEmit`, ESLint (flat config) |
| `test` | Unit (Jest) + E2E (Node test runner; PostgreSQL va Redis kerak — `test/setup-env.ts`) |
| `prisma:migrate` | Dev migratsiya |
| `prisma:deploy` | `scripts/migrate.sh`: `MIGRATE_DATABASE_URL` bilan `migrate deploy` + oylik partitsiyalar |
| `prisma:partitions` | Faqat partitsiyalarni yaratish (oylik cron, migrator roli bilan) |
| `prisma:seed` | Boshlang'ich ma'lumotlar (idempotent) |
| `audit:deps` | `pnpm audit --prod --audit-level=high` |

## Docker

```bash
docker build -f apps/api/Dockerfile -t zornavo-api .     # kontekst — repo ildizi
```

Root bo'lmagan `node` foydalanuvchisi, faqat production bog'liqliklari, Prisma CLI va engine'lar image ichida:
`npx --no-install prisma migrate deploy` yoki `sh scripts/migrate.sh` (tavsiya: partitsiyalarni ham yaratadi).
Entrypoint migratsiyani faqat `RUN_MIGRATIONS=true` yoki `MIGRATE_DATABASE_URL` berilganda bajaradi.

## Endpointlar

| Metod | Yo'l | Izoh |
| --- | --- | --- |
| GET | `/health`, `/health/live` | DB + Redis (503 agar biri ishlamasa), liveness |
| GET | `/metrics` | Prometheus (faqat ichki tarmoq) |
| GET | `/settings/public` | Mijozlarga ochiq sozlamalar |
| POST | `/auth/phone/request`, `/auth/phone/verify` | SMS OTP |
| POST | `/auth/email/register`, `/auth/email/login` | Email + parol |
| POST | `/auth/google`, `/auth/telegram` | Ijtimoiy kirish |
| POST | `/auth/refresh`, `/auth/logout` | Rotatsiya; cookie rejimida CSRF |
| GET/DELETE | `/auth/sessions`, `/auth/sessions/:id` | Sessiyalar |
| GET/DELETE | `/auth/identities`, `/auth/identities/:id` | Kirish usullari (o'chirish — step-up) |
| POST | `/auth/link/phone/request`, `/auth/link/phone/verify`, `/auth/link/email`, `/auth/link/google`, `/auth/link/telegram` | Bog'lash |
| POST/DELETE | `/auth/mfa/totp/setup`, `/auth/mfa/totp/confirm`, `/auth/mfa/verify`, `/auth/mfa/recovery-codes`, `/auth/mfa` | 2FA |
| POST | `/auth/step-up/sms`, `/auth/step-up` | Qayta tasdiqlash |
| GET/PATCH | `/me` | Profil (displayName, locale, hideExplicit) |
| GET | `/home`, `/tracks/:id`, `/albums/:id`, `/artists/:id` | Katalog (ID yoki slug) |
| GET | `/tracks/:id/stream?quality=` | Imzolangan CDN havola |
| POST | `/media/uploads`, `/media/uploads/:id/complete` | Presigned yuklash |
| GET | `/media/keys/:keyId` | HLS kaliti |
| GET/PUT | `/admin/settings`, `/admin/settings/:key` | `staff` + 2FA + ruxsat `settings.manage` (PUT — step-up, audit) |
| GET | `/admin/audit-logs` | `staff` + 2FA + ruxsat `audit.read` |

Web mijozlar `X-Auth-Transport: cookie` yuboradi (httpOnly cookie + `X-CSRF-Token`), mobil — `Authorization: Bearer`.
Xato formati: `{ statusCode, code, message, details? }`.
