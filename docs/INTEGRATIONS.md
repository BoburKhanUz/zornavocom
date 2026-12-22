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
| `payments.card` | `provider=stripe` → `GET /v1/balance`; boshqalar — format |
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

## Provayderlarni ulash (koordinator uchun — har biri bir qatorli o'zgarish)

`IntegrationsModule` global — import shart emas, faqat konstruktorga inject qiling:

```ts
import { IntegrationConfigService } from '../../integrations';

constructor(private readonly integrations: IntegrationConfigService, /* ... */) {}
```

Keyin `this.config.get('ESKIZ_EMAIL')` o'rniga:

| Provayder (fayl) | Hozir (env) | Yangi |
|---|---|---|
| Eskiz (`sms/providers/eskiz.provider.ts`) | `ESKIZ_EMAIL`, `ESKIZ_PASSWORD`, `ESKIZ_FROM`, `ESKIZ_API_URL` | `const { email, password, from, apiUrl } = await this.integrations.get('sms.eskiz')` |
| Play Mobile (`sms/providers/playmobile.provider.ts`) | `PLAYMOBILE_LOGIN/PASSWORD/ORIGINATOR/API_URL` | `const { login, password, originator, apiUrl } = await this.integrations.get('sms.playmobile')` |
| OnlineGroup (`sms/providers/onlinegroup.provider.ts`, webhook controller) | `ONLINEGROUP_API_KEY`, `ONLINEGROUP_WEBHOOK_SECRET`, `ONLINEGROUP_WEBHOOK_IPS`, `ONLINEGROUP_FROM`, `ONLINEGROUP_BASE_URL` | `const { apiKey, webhookSecret, webhookIps, from, baseUrl } = await this.integrations.get('sms.onlinegroup')` (`webhookIps` — vergulli satr: `.split(',').map(s => s.trim()).filter(Boolean)`) |
| Payme (billing) | `PAYME_*` | `const { merchantId, key, testKey } = await this.integrations.get('payments.payme')` |
| Click (billing) | `CLICK_*` | `const { serviceId, merchantId, secretKey, merchantUserId } = await this.integrations.get('payments.click')` |
| Uzum (billing) | `UZUM_*` | `const { terminalId, apiKey, webhookSecret } = await this.integrations.get('payments.uzum')` |
| Xalqaro karta (billing) | `CARD_*` | `const { provider, publishableKey, secretKey, webhookSecret } = await this.integrations.get('payments.card')` |
| Google (`auth/strategies/google.verifier.ts`) | `GOOGLE_CLIENT_IDS` (csv) | `const g = await this.integrations.get('auth.google'); const audience = [g.webClientId, g.iosClientId, g.androidClientId].filter(Boolean)` (env `GOOGLE_CLIENT_IDS` ni ham qo'shib qo'yish mumkin — orqaga moslik) |
| Apple (auth) | `APPLE_*` | `const { teamId, keyId, serviceId, privateKey } = await this.integrations.get('auth.apple')` |
| Telegram (`auth/strategies/telegram.verifier.ts`) | `TELEGRAM_BOT_TOKEN` | `const { botToken, botName } = await this.integrations.get('messaging.telegram')` |
| Turnstile (`auth/turnstile.service.ts`) | `TURNSTILE_SECRET_KEY` | `const { secretKey, siteKey } = await this.integrations.get('security.turnstile')` |
| SMTP (worker/bildirishnomalar) | `SMTP_*` | `const { host, port, user, password, from } = await this.integrations.get('email.smtp')` |
| Expo push (worker) | `EXPO_ACCESS_TOKEN` | `const { accessToken } = await this.integrations.get('push.expo')` |

* Majburiy maydonlar: `requireIntegrationFields('sms.eskiz', cfg, 'email', 'password')` — yo'q bo'lsa qiymatsiz xato tashlaydi.
* Sinxron `isConfigured()` uchun: `const c = this.integrations.peek('sms.eskiz'); return Boolean(c.email && c.password);`
* Provayder ichida token keshi bo'lsa (Eskiz JWT), kalit o'zgarganini aniqlash uchun keshni `email+password` xeshiga bog'lang yoki har `401` da qayta login qiling.
* Qiymatlarni hech qachon logga yozmang; xato matniga URL qo'shmang (Telegram tokeni URL ichida).
* Mobil/web klientlarga kerak bo'lgan ochiq qiymatlar (Google client ID, Turnstile site key, Telegram bot nomi) hozircha build-time `NEXT_PUBLIC_*`/`EXPO_PUBLIC_*`; kerak bo'lsa `GET /settings/public` ga `integrations.peek(...)` dan ochiq maydonlarni qo'shish mumkin (sirlarni emas!).

### Worker

Worker Nest ilovasi bo'lsa — `IntegrationsModule` ni import qiling (u `PrismaService`, `REDIS`, `FieldEncryptionService` ni talab qiladi).
Nest'siz bo'lsa — framework'siz `IntegrationConfigResolver` (`apps/api/src/integrations/integration-config.core.ts`):

```ts
const resolver = new IntegrationConfigResolver({
  env: process.env,
  loadRows: (id) => prisma.integrationSecret.findMany({ where: id ? { integration: id } : {}, select: { integration: true, field: true, valueEnc: true } }),
  decrypt: (payload, aad) => fieldEncryption.decrypt(payload, aad),
});
subscriber.subscribe('integrations:invalidate'); subscriber.on('message', (_c, id) => resolver.invalidate(id as never));
const { accessToken } = await resolver.get('push.expo');
```

## Yangi integratsiya qo'shish

1. `INTEGRATIONS` registry'ga yozuv (maydonlar: `kind` secret/public, `format`, `required`, `env` zaxira nomlari, `showLast4`).
2. Kerak bo'lsa `IntegrationTesterService.run()` ga tekshiruv (xavfsiz, pul yechmaydigan, xabar yubormaydigan so'rov).
3. Admin i18n: `integrations.names/descriptions/fields` (uz, ru, en).
4. `.env.example` ga env zaxira nomlari.

## Kalit almashtirish (FIELD_ENCRYPTION_KEYS)

Yangi versiya qo'shilib `FIELD_ENCRYPTION_ACTIVE_VERSION` o'zgartirilgach, eski qiymatlar o'z versiyasi bilan ochilaveradi.
Qayta shifrlash uchun panelda qiymatni qayta saqlang (yoki skript: har qatorni `decrypt` → `encrypt` bir xil AAD bilan).
