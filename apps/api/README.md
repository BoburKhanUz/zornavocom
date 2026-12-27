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
pnpm dev                               # http://localhost:4000, Swagger: /docs (SWAGGER_ENABLED=true bo'lsa)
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
docker build -f apps/api/Dockerfile -t zornavo-api .                                  # runtime (standart)
docker build -f apps/api/Dockerfile --target migrate -t zornavo-api-migrate .         # migratsiya image'i
docker run --rm -e MIGRATE_DATABASE_URL=... zornavo-api-migrate                       # sh scripts/migrate.sh
```

Root bo'lmagan `node` foydalanuvchisi. Runtime image'da faqat production bog'liqliklari va generatsiya qilingan
Prisma client (query engine) — **Prisma CLI yo'q** (`prisma` devDependency). Migratsiya `migrate` target image'ida
(CLI + schema engine): `sh scripts/migrate.sh` (migratsiyalar + partitsiyalar). Runtime entrypoint `RUN_MIGRATIONS=auto`
rejimida CLI bo'lmasa migratsiyani o'tkazib yuboradi.

## Endpointlar

| Metod | Yo'l | Izoh |
| --- | --- | --- |
| GET | `/health`, `/health/live`, `/health/details` | Holat (`{status}`, 503 agar DB/Redis ishlamasa), liveness; tafsilotlar — faqat ichki tarmoq + `METRICS_TOKEN` |
| GET | `/metrics` | Prometheus (faqat ichki tarmoq) |
| GET | `/settings/public` | Mijozlarga ochiq sozlamalar |
| POST | `/auth/phone/request`, `/auth/phone/verify` | SMS OTP |
| POST | `/auth/email/register`, `/auth/email/login` | Email + parol (register — doim `202 {status:'accepted'}`, keyin login) |
| POST | `/auth/google`, `/auth/telegram` | Ijtimoiy kirish |
| POST | `/auth/refresh`, `/auth/logout` | Rotatsiya; cookie rejimida CSRF |
| GET/DELETE | `/auth/sessions`, `/auth/sessions/:id` | Sessiyalar |
| GET/DELETE | `/auth/identities`, `/auth/identities/:id` | Kirish usullari (o'chirish — step-up) |
| POST | `/auth/link/phone/request`, `/auth/link/phone/verify`, `/auth/link/email`, `/auth/link/google`, `/auth/link/telegram` | Bog'lash (step-up; 2FA yoqilgan bo'lsa 2FA sessiya) |
| POST/DELETE | `/auth/mfa/totp/setup`, `/auth/mfa/totp/confirm`, `/auth/mfa/verify`, `/auth/mfa/recovery-codes`, `/auth/mfa` | 2FA (omil bor bo'lsa setup/confirm — 2FA sessiya + step-up; xodimning birinchi omili — `enrolmentToken`) |
| POST | `/auth/step-up/sms`, `/auth/step-up` | Qayta tasdiqlash |
| GET/PATCH | `/me` | Profil (displayName, locale, hideExplicit) |
| GET | `/home`, `/tracks/:id`, `/albums/:id`, `/artists/:id` | Katalog (ID yoki slug) |
| GET | `/tracks/:id/stream?quality=` | Imzolangan CDN havola |
| POST | `/media/uploads`, `/media/uploads/:id/complete` | Presigned yuklash |
| GET | `/media/keys/:keyId` | HLS kaliti |
| GET/PUT | `/admin/settings`, `/admin/settings/:key` | `staff` + 2FA + ruxsat `settings.manage` (PUT — step-up, audit; sezgir kalitlar — `202`, to'rt ko'z) |
| GET/POST | `/admin/approval-requests`, `/admin/approval-requests/:id/approve`, `.../reject` | To'rt ko'z: ro'yxat, tasdiqlash/rad (boshqa admin, step-up) |
| POST | `/admin/users/:id/ban`, `/admin/users/:id/unban` | `users.block` + step-up; `full` ban — tokenlar darhol bekor |
| POST | `/admin/users/:id/mfa-enrolment-token` | `admins.manage` + step-up: xodimning birinchi 2FA omili uchun bir martalik token |
| GET | `/admin/audit` | `staff` + 2FA + ruxsat `audit.read` |
| GET/PUT | `/me/username`, `/me/username/availability` | Ommaviy `@username`: holat, o'rnatish (cooldown, band nomlar — settings), bandlikni tekshirish (rate limit) |
| GET | `/users/by-username/:username` | Ochiq: `/u/<nom>` profili (eski nom yo'naltirish oynasida — `redirected: true`) |
| GET/POST | `/auth/mfa/recovery-codes` | Zaxira kodlar: qolgan soni / qayta yaratish (step-up) |
| GET | `/support/limits` | Murojaat ilovalari chegaralari (`support_attachment_limits`) |

Web mijozlar `X-Auth-Transport: cookie` yuboradi (httpOnly cookie + `X-CSRF-Token`), mobil — `Authorization: Bearer`.
Xato formati: `{ statusCode, code, message, details? }`.
