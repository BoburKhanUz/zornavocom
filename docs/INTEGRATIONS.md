# Integratsiyalar seyfi (admin panel → Integratsiyalar)

Super admin deploydan keyin uchinchi tomon kalitlarini (SMS, to'lov, OAuth, SMTP, push, captcha) **admin panelda**
kiritadi — server env'ini tahrirlash shart emas. Registry (yagona manba): `packages/shared/src/contracts/integrations.ts`.

## Xavfsizlik modeli

| Talab | Amalga oshirilishi |
|---|---|
| Kim | Faqat `integrations.manage` (SUPER_ADMIN_ONLY — `admin` roli ham ololmaydi) + 2FA tasdiqlangan sessiya |
| Yozish | `@StepUp(300)`, rate limit 10/daq, audit (faqat maydon nomlari) |
| To'lov kalitlari (`payments.*`) | To'rt ko'z: `PUT` → `202 { approvalRequest }` → **boshqa** super admin `POST /admin/approval-requests/:id/approve` → qo'llanadi. Qaror qiluvchida ham `integrations.manage` bo'lishi shart |
| Saqlash | `integration_secrets.value_enc` — `FieldEncryptionService` (AES-256-GCM, versiyali kalitlar), AAD = `integration:<id>:<field>`; DB CHECK ochiq matnni rad etadi |
| Tasdiq so'rovi | Yangi qiymatlar `approval_requests.payload.valuesEnc` da shifrlangan (AAD: integratsiya + so'rovchi); API ro'yxati/javoblari `valuesEnc`ni hech qachon qaytarmaydi |
| O'qish | Sirlar hech qachon qaytmaydi: `configured`, `source`, `last4` (faqat `showLast4` va ≥12 belgi), `updatedAt/By`. Ochiq maydonlar (client id, site key, login) ochiq qaytadi |
| IP | `ip_allowlist` da `scope = 'integrations'` yozuvi bo'lsa — barcha `/admin/integrations*` faqat shu CIDR'lardan (`403 IP_NOT_ALLOWED`) |
| Infra sirlari | `storage.*`, `infra.*` — `readOnly`: DB/Redis URL, JWT/OTP/maydon shifrlash/CDN kalitlari, ilovaning o'z S3/R2 va backup kalitlari **faqat env/sops**; panel faqat holatni ko'rsatadi, `PUT`/`test` → `403 INTEGRATION_READ_ONLY` |

## API

| Metod | Yo'l | Izoh |
|---|---|---|
| GET | `/admin/integrations` | `IntegrationStatus[]` |
| GET | `/admin/integrations/:id` | `IntegrationStatus` |
| GET | `/admin/integrations/:id/history?limit=30` | audit asosida (`IntegrationHistoryEntry[]`) |
| PUT | `/admin/integrations/:id` | `{ values: {field: value}, clear: [field], reason? }` → 200 `{ applied, integration }` yoki 202 `{ approvalRequired, approvalRequest }`; xato: `400 INVALID_INTEGRATION_VALUE` (`details: [{field, code}]` — qiymatsiz), `409 INTEGRATION_APPROVAL_PENDING` |
| POST | `/admin/integrations/:id/test` | `{ ok, code, detail, latencyMs, at }`; step-up, 10/daq |

Test kodlari: `OK, NOT_CONFIGURED, NOT_SUPPORTED, INVALID_CONFIG, AUTH_FAILED, TIMEOUT, NETWORK_ERROR, UPSTREAM_ERROR`.
`detail` — faqat HTTP status / bot nomi kabi sirsiz izoh; provayder javobi tanasi va xato matni (Telegram tokeni URL'da!) hech qachon qaytmaydi. Timeout — 8 s.

| Integratsiya | Tekshiruv |
|---|---|
| `sms.eskiz` | `POST {apiUrl}/auth/login` (token olinadi, SMS yuborilmaydi) |
| `sms.onlinegroup` | `GET {baseUrl}/v1/sms?limit=1` (`X-API-Key`) |
| `sms.playmobile` | yo'q (xavfsiz endpoint yo'q) |
| `payments.payme/click/uzum` | lokal format (merchant API'lari kiruvchi — ping yo'q) |
| `payments.card` | Octo: `shopId` raqamli, `secret` uzunligi (lokal format — Octo'da test endpoint yo'q) |
| `auth.google` | client ID formati |
| `auth.apple` | team/key ID formati + `.p8` kalit ES256 (P-256) bilan imzolay olishi |
| `messaging.telegram` | `getMe` (+ bot nomi mosligi) |
| `email.smtp` | ulanish → EHLO → STARTTLS (465 — darhol TLS) → `AUTH PLAIN` → QUIT; TLS'siz serverga parol yuborilmaydi |
| `push.expo` | `POST api.expo.dev/graphql { meActor }` |
| `security.turnstile` | `siteverify` soxta javob bilan: `invalid-input-secret` → AUTH_FAILED |

## Qiymatni hal qilish (resolution)

`IntegrationConfigService.get(id)` — har bir maydon uchun: **seyf (DB) > env (registry'dagi `env` ro'yxati, birinchi bo'sh bo'lmagani) > `default`**.
Natija xotirada 30 s keshlanadi; o'zgarishda `integrations:invalidate` Redis kanaliga xabar — barcha API/worker instansiyalari keshni darhol tozalaydi
(pub/sub ishlamasa ham 30 s ichida yangilanadi). Ishga tushishda hammasi bitta so'rov bilan oldindan yuklanadi (`peek()` uchun).
Deshifrlab bo'lmagan qiymat (kalit yo'q/buzilgan) logga (qiymatsiz) yoziladi va env zaxirasiga tushiladi.

> Eslatma: `@nestjs/config` validatsiyadan keyin standart qiymatlarni `process.env` ga yozadi — shuning uchun masalan `ESKIZ_API_URL`
> panelda "Server env" manbasi bilan ko'rinadi. Bu to'g'ri: qiymat haqiqatan serverdan keladi.

## Provayderlar qanday ulangan (holat)

Barcha provayderlar `IntegrationConfigService` orqali o'qiydi (seyf > env > default). Konstruktorda `@Optional()` —
seyf servisi yo'q kontekstda (unit testlar) eski `AppConfig`/env yo'li ishlaydi. Sinxron joylarda `peek()` (xotira keshi,
ishga tushishda oldindan yuklanadi, muddati o'tsa fonda yangilanadi), asinxron joylarda `get()`.

| Provayder (fayl) | Integratsiya | Qanday o'qiladi | Env zaxirasi |
|---|---|---|---|
| Eskiz (`sms/providers/eskiz.provider.ts`) | `sms.eskiz` | `peek` (`cfg()`); hisob/parol almashsa JWT keshi tashlanadi | `ESKIZ_EMAIL/PASSWORD/FROM/API_URL` |
| Play Mobile (`sms/providers/playmobile.provider.ts`) | `sms.playmobile` | `peek` | `PLAYMOBILE_LOGIN/PASSWORD/ORIGINATOR/API_URL` |
| OnlineGroup (`sms/providers/onlinegroup.provider.ts`) | `sms.onlinegroup` | `peek` (`apiKey`, `baseUrl`) | `ONLINEGROUP_API_KEY` (`_TOKEN`), `ONLINEGROUP_BASE_URL` |
| OnlineGroup webhook (`sms/sms-webhook.controller.ts`) | `sms.onlinegroup` | `get` (`webhookSecret`, `webhookIps` — vergulli satr) | `ONLINEGROUP_WEBHOOK_SECRET/IPS` |
| OTP (`auth/otp.service.ts`) | — | `SmsService.sendOtp` (provayder zanjiri + yetkazish jurnali) | — |
| Payme / Click / Uzum / Octo (`billing/billing.config.ts`) | `payments.payme/click/uzum/card` | `BillingConfig.env` getter: kalit maydonlari `peek` dan, URL/allowlist/timeout — env | `PAYME_*`, `CLICK_*`, `UZUM_*`, `OCTO_*` (eski `UZUM_TERMINAL_ID`, `UZUM_WEBHOOK_SECRET`, `CARD_SECRET_KEY`, `CARD_WEBHOOK_SECRET` — ikkinchi o'rinda) |
| Google (`auth/strategies/google.verifier.ts`) | `auth.google` | `get`: `aud` = web/iOS/Android client ID ∪ `GOOGLE_CLIENT_IDS` | `GOOGLE_*_CLIENT_ID`, `GOOGLE_CLIENT_IDS` |
| Apple (`auth/strategies/apple.verifier.ts`) | `auth.apple` | `get`: `aud` = `serviceId` ∪ `APPLE_CLIENT_IDS` (iOS bundle ID'lar) | `APPLE_SERVICE_ID`, `APPLE_CLIENT_IDS` |
| Telegram (`auth/auth.service.ts`, `assertTelegram`) | `messaging.telegram` | `get` (`botToken`) | `TELEGRAM_BOT_TOKEN` |
| Turnstile (`auth/turnstile.service.ts`) | `security.turnstile` | `enabled` — `peek`, `verify` — `get` | `TURNSTILE_SECRET_KEY` |
| SMTP (`apps/worker/src/notifications/mailer.ts`) | `email.smtp` | `isConfigured` — `peek`, yuborish — `get`; host/port/login almashsa transport qayta quriladi | `SMTP_HOST/PORT/USER/PASSWORD`, `SMTP_FROM` (`MAIL_FROM`) |
| Expo push (`apps/worker/src/notifications/expo-push.ts`) | `push.expo` | `get` (`accessToken`) | `EXPO_ACCESS_TOKEN` |

Billing provayder maydonlari aynan billing o'qiydigan qiymatlarga mos: `payments.uzum` = `serviceId`, `webhookLogin`,
`webhookPassword`, `hmacSecret`; `payments.card` (Octo) = `provider` (`octo`), `shopId`, `secret`, `uniqueKey`, `apiUrl`.
Admin panel (Integratsiyalar) billing ishlashi uchun kerak bo'lgan barcha kalitlarni sozlay oladi (to'rt ko'z).

**Eski maydon nomlari (ko'chirish).** Avvalgi registrda `payments.uzum` = `terminalId`, `apiKey`, `webhookSecret` va
`payments.card` = `provider` (stripe/checkout/other), `publishableKey`, `secretKey`, `webhookSecret` edi. Bunday qatorlar
endi o'qilmaydi. API ishga tushishda (`IntegrationLegacyMigrationService`, `apps/api/src/integrations/legacy-vault-migration.ts`)
idempotent ko'chirish bajariladi: `terminalId→serviceId`, `webhookSecret→hmacSecret` (uzum), `secretKey→secret`,
`webhookSecret→uniqueKey` (card) — yangi AAD bilan qayta shifrlanadi, eski qator o'chiriladi, yangi maydon to'ldirilgan
bo'lsa ustidan yozilmaydi. Mos maydoni yo'q (`apiKey`, `publishableKey`) yoki yaroqsiz qiymat (`provider≠octo`) — logda
`qayta kiritish kerak` (faqat integratsiya/maydon nomlari, qiymatlar hech qachon). Qo'lda: `pnpm --filter @zornavo/api
integrations:legacy-migrate [--dry-run] [--purge]` (`--purge` — e'tiborsiz qolgan eski qatorlarni o'chiradi; qayta kiritish
kerak bo'lsa chiqish kodi 2). Ishga tushishda o'chirish: `INTEGRATIONS_LEGACY_MIGRATION=off`.

Worker `apps/worker/src/common/api-shared.module.ts` da `IntegrationConfigService` ni (`INTEGRATIONS_ENV = process.env`)
global qilib beradi — API bilan bir xil seyf va bir xil invalidatsiya kanali.

* Majburiy maydonlar: `requireIntegrationFields('sms.eskiz', cfg, 'email', 'password')` — yo'q bo'lsa qiymatsiz xato tashlaydi.
* Sinxron `isConfigured()` uchun: `const c = this.integrations.peek('sms.eskiz'); return Boolean(c.email && c.password);`
* Provayder ichida token keshi bo'lsa (Eskiz JWT), kalit o'zgarganini aniqlash uchun keshni `email+password` xeshiga bog'lang yoki har `401` da qayta login qiling.
* Qiymatlarni hech qachon logga yozmang; xato matniga URL qo'shmang (Telegram tokeni URL ichida).
* Mobil/web klientlarga kerak bo'lgan ochiq qiymatlar (Google client ID, Turnstile site key, Telegram bot nomi) hozircha build-time `NEXT_PUBLIC_*`/`EXPO_PUBLIC_*`; kerak bo'lsa `GET /settings/public` ga `integrations.peek(...)` dan ochiq maydonlarni qo'shish mumkin (sirlarni emas!).

### Worker

Worker — Nest ilovasi: `ApiSharedModule` (`apps/worker/src/common/api-shared.module.ts`) `IntegrationConfigService` ni beradi.
Nest'siz skript uchun framework'siz `IntegrationConfigResolver` (`apps/api/src/integrations/integration-config.core.ts`) bor.

## Yangi integratsiya qo'shish

1. `INTEGRATIONS` registry'ga yozuv (maydonlar: `kind` secret/public, `format`, `required`, `env` zaxira nomlari, `showLast4`).
2. Kerak bo'lsa `IntegrationTesterService.run()` ga tekshiruv (xavfsiz, pul yechmaydigan, xabar yubormaydigan so'rov).
3. Admin i18n: `integrations.names/descriptions/fields` (uz, ru, en).
4. `.env.example` ga env zaxira nomlari.

## Kalit almashtirish (FIELD_ENCRYPTION_KEYS)

Yangi versiya qo'shilib `FIELD_ENCRYPTION_ACTIVE_VERSION` o'zgartirilgach, eski qiymatlar o'z versiyasi bilan ochilaveradi.
Qayta shifrlash uchun panelda qiymatni qayta saqlang (yoki skript: har qatorni `decrypt` → `encrypt` bir xil AAD bilan).

## Telegram bot (kirish va bildirishnomalar)

Sozlash (super admin):

1. Telegram'da `@BotFather` → `/newbot` → nom (`ZoʻrNavo`) va `bot` bilan tugaydigan username bering.
2. BotFather bergan tokenni **o'zingiz** admin panel → Integratsiyalar → «Telegram bot» ga kiriting (bot nomi `@` siz). Chatga yoki
   GitHub'ga yozmang. «Test» — `getMe` javobi yashil bo'lsa tayyor.
3. ~1 daqiqada saytda «Telegram orqali kirish» tugmasi chiqadi (`/settings/public` → `telegram_bot`). O'chirish — integratsiyani
   o'chirish kifoya.

Ishlashi: API `getUpdates` (long polling) bilan tinglaydi — ochiq webhook manzili yo'q; bir nechta API nusxasidan bittasi (Redis
qulfi `tgb:poll:lock`). Bitta token ikki muhitda ishlatilsa birida `TELEGRAM_BOT_POLLING=false`. Serverdan `api.telegram.org` ga
chiqish ochiq bo'lishi shart.

* Kirish: `POST /auth/telegram/bot/start` → bot havolasi + maxfiy `requestId`; kod faqat shu `requestId` bilan ishlaydi
  (`/auth/telegram/bot/verify`), bir martalik, muddati va urinishlari `otp_limits` dan. Faqat odamning o'z kontakti qabul qilinadi.
* Sozlamalardan ulash (`/me/telegram/link`) — faqat bildirishnoma kanali, kirish usuli emas.
* Xabarlar: worker `TelegramSender` (soniyasiga ≤25 ta), sokin soatlar push bilan bir xil, aksiya/yangiliklar — faqat rozilik bilan.
* Oddiy raqam bilan kirish: kod avval botga (raqamini botda tasdiqlagan va shu akkauntga ulangan odamga), Telegram javob bermasa
  darhol, qayta so'ralsa ham — SMS (`TelegramOtpSender`). Raqam bog'lash va step-up kodlari doim SMS. Javobda kanal
  aytilmaydi. O'chirish: admin → Sozlamalar → SMS → «Telegram bot» (`otp_telegram_first`).
* San'atkorga haftalik hisobot: dushanba 10:10 (Toshkent), `artist-weekly-report` vazifasi; balans faqat egasiga. O'chirish:
  o'sha joyda (`artist_weekly_report_enabled`); san'atkor o'zi — `/settings` yoki bildirishnoma sozlamalarida.
