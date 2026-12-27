# Kuzatuv (observability)

Metrikalar va loglar: Prometheus + Grafana + Loki/Alloy, ogohlantirishlar — Alertmanager → Telegram
(`infra/README.md` §8, `infra/prod/compose.monitoring.yml`). Bu hujjat — **ilova xatolarini kuzatish** (error tracking).

## Xatolarni kuzatish: Sentry SDK + GlitchTip

Barcha ilovalar rasmiy Sentry SDK'laridan foydalanadi; DSN formati Sentry va **GlitchTip** (ochiq kodli, Sentry
protokoliga mos) uchun bir xil, shuning uchun bir xil kod sentry.io bilan ham, o'z serverimizdagi GlitchTip bilan ham
ishlaydi. Tavsiya — GlitchTip: shaxsga doir ma'lumotlar O'zbekiston hududidagi serverda qoladi.

| Ilova | SDK | Qayerda ishga tushadi | Nima yuboriladi |
| --- | --- | --- | --- |
| `apps/api` | `@sentry/node` | `src/instrument.ts` (main.ts birinchi importi) | `AllExceptionsFilter`: faqat **5xx va noma'lum xatolar** (4xx — yo'q). Teglar: route shabloni, method, status, xato kodi; `requestId`; ichki user UUID |
| `apps/worker` | `@sentry/node` | `src/instrument.ts` | BullMQ vazifasi **yakuniy** xatosi (barcha urinishlar tugaganda / dead-letter): navbat, vazifa nomi, urinishlar, jobId. **Payload yuborilmaydi.** Worker `error` hodisalari ham |
| `apps/web`, `apps/studio`, `apps/admin` | `@sentry/nextjs` | `src/instrumentation-client.ts` (brauzer), `src/instrumentation.ts` `register` + `onRequestError` (server) | Brauzerdagi ushlanmagan xatolar, web `error.tsx` chegarasi ushlagan xatolar, SSR/route handler xatolari |
| `apps/mobile` | `@sentry/react-native` | `index.ts` (`initObservability`) | `logger.error(...)` chaqiriqlari va ushlanmagan JS/native xatolar |

**DSN bo'sh bo'lsa SDK umuman ishga tushmaydi** — tarmoq so'rovi yo'q, xato yo'q. Next.js brauzerida va mobilda
SDK moduli ham yuklanmaydi (dinamik import / lazy `require`). Noto'g'ri DSN — o'chiq deb hisoblanadi (ogohlantirish logi).

### Shaxsga doir ma'lumotlar (ZRU-547) — nima yuborilmaydi

Qoidalar bitta joyda: `packages/shared/src/contracts/observability.ts`; har ilova `beforeSend`,
`beforeSendTransaction` va `beforeBreadcrumb` da ishlatadi:

- foydalanuvchi: faqat ichki `id` (UUID). Telefon/email `id` sifatida berilsa ham rad etiladi (`safeUserId`);
- so'rov: `data` (tana), `cookies`, `env` (REMOTE_ADDR) olib tashlanadi; sarlavhalardan faqat `user-agent`,
  `accept-language`, `content-type`, `content-length`, `x-request-id` qoladi (Authorization/Cookie — hech qachon);
  query qiymatlari `[redacted]`;
- matnlar (xabar, exception, breadcrumb, extra, teglar, span tavsifi): telefon raqamlar (`+998 …`, `90 123 45 67`,
  uzun raqamlar — karta/hisob), email, JWT, `Bearer …`, `token=`/`sig=`/`password=`/`code=` kabi parametrlar, IPv4/IPv6;
- maxfiy kalit nomlari (`password`, `token`, `phone`, `email`, `cookie`, `authorization`, `inn`, `card`, …) — qiymat
  `[redacted]`; stack frame lokal o'zgaruvchilari; geo kontekst;
- SDK v11 (`@sentry/node`, `@sentry/nextjs`): `dataCollection` minimal (`userInfo`, `cookies`, `httpBodies`,
  `urlQueryParams`, `stackFrameVariables`, `queues`, `databaseQueryData` — o'chiq). Mobil SDK (v8): `sendDefaultPii: false`,
  `attachScreenshot`/`attachViewHierarchy`/`enableCaptureFailedRequests: false`.

Testlar: har ilovada (`apps/api/src/common/observability/sentry.spec.ts`, `apps/worker/src/common/observability.spec.ts`,
`apps/{web,studio,admin}/src/lib/observability.test.ts`, `apps/mobile/src/__tests__/observability.test.ts`) — tozalash,
"DSN yo'q ⇒ no-op", filtr (`all-exceptions.filter.spec.ts`: 4xx yuborilmaydi) va CSP.

### Muhit o'zgaruvchilari

| O'zgaruvchi | Ilova | Izoh |
| --- | --- | --- |
| `SENTRY_DSN` | api, worker, Next server | Bo'sh — o'chiq |
| `SENTRY_ENVIRONMENT` | api, worker, Next server | Bo'sh — `NODE_ENV` |
| `SENTRY_RELEASE` | api, worker, Next server | Prod compose `IMAGE_TAG` (git SHA) beradi |
| `SENTRY_SAMPLE_RATE` / `SENTRY_TRACES_SAMPLE_RATE` | hammasi | 0..1; standart 1 / 0 (tracing o'chiq) |
| `NEXT_PUBLIC_SENTRY_DSN` (+ `_ENVIRONMENT`, `_RELEASE`, `_SAMPLE_RATE`, `_TRACES_SAMPLE_RATE`) | web, studio, admin brauzeri | **Build vaqtida** kodga yoziladi (Docker build arg, `vars.NEXT_PUBLIC_SENTRY_DSN`) |
| `EXPO_PUBLIC_SENTRY_DSN` (+ `_ENVIRONMENT`, `_RELEASE`, …) | mobile | EAS profil env; muhit bo'sh bo'lsa `APP_ENV` |
| `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_URL`, `SENTRY_AUTH_TOKEN` | mobile EAS build | Ixtiyoriy source map yuklash (pastda) |

Prod (`infra/prod/.env.prod.example`): `SENTRY_DSN_API`, `SENTRY_DSN_WORKER` (bo'sh — API'niki), `SENTRY_DSN_WEB_SERVER`
(Next SSR), `SENTRY_SAMPLE_RATE`, `SENTRY_TRACES_SAMPLE_RATE`.

### CSP

Brauzer SDK hodisalarni DSN manbasiga (`https://errors.zornavo.com/api/<id>/envelope/`) yuboradi. Web middleware va
panellar (`@zornavo/panel-ui/security` `buildCsp({ observabilityOrigin })`) `connect-src` ga **faqat** shu manbani
qo'shadi — xuddi o'sha build vaqtidagi `NEXT_PUBLIC_SENTRY_DSN` dan (kalit CSP'ga tushmaydi). DSN bo'sh — CSP o'zgarmaydi.

### O'z serverimizdagi GlitchTip (`--profile observability`)

`infra/prod/docker-compose.yml`: `glitchtip-web`, `glitchtip-worker` (Celery + beat), `glitchtip-migrate`,
`glitchtip-postgres`, `glitchtip-valkey`. Standart **o'chiq**; yoqish:

1. `.env` ga: `OBSERVABILITY_ENABLED=true`, `GLITCHTIP_SECRET_KEY` va `GLITCHTIP_DB_PASSWORD` (`openssl rand -hex 32`),
   ixtiyoriy `GLITCHTIP_EMAIL_URL` (taklif xatlari uchun), `GLITCHTIP_MAX_EVENT_LIFE_DAYS` (standart 30 — hodisalar
   30 kundan keyin o'chiriladi).
2. Cloudflare DNS: `errors.<DOMAIN>` → server (boshqa subdomenlar kabi proxied).
3. `deploy.sh` (profilni o'zi qo'shadi). Birinchi admin: `docker compose … exec glitchtip-web ./manage.py createsuperuser`.
   Ro'yxatdan o'tish va tashkilot yaratish yopiq (`ENABLE_USER_REGISTRATION=false`).
4. GlitchTip'da loyihalar: `zornavo-api`, `zornavo-worker`, `zornavo-web`, `zornavo-studio`, `zornavo-admin`,
   `zornavo-mobile` → DSN'larni env'ga yozing.

Tarmoq: UI (`errors.<DOMAIN>`) — `admin-allowlist`, SDK ingest yo'llari (`/api/<id>/envelope|store/`) — ommaviy,
rate-limit va body-limit bilan (brauzer va mobil ilovalar yuboradi). Next.js konteynerlari internetga chiqmaydi
(`edge` ichki tarmoq), shuning uchun ularning server DSN'i — ichki manzil: `SENTRY_DSN_WEB_SERVER=http://<kalit>@glitchtip-web:8000/<id>`
(`observability` ichki tarmog'i). API va worker ham ichki manzilni ishlatishi mumkin (tashqi trafiksiz).

sentry.io ishlatilsa: GlitchTip profili kerak emas; Next SSR xatolari uchun web/studio/admin ga `egress` tarmog'ini
qo'shish kerak bo'ladi (aks holda faqat brauzer xatolari yuboriladi).

### Mobil source map (ixtiyoriy)

`app.config.ts`: `SENTRY_ORG` va `SENTRY_PROJECT` berilsa `@sentry/react-native/expo` plagini qo'shiladi va EAS build
release source map'larini yuklaydi. `SENTRY_AUTH_TOKEN` — faqat EAS secret (`eas secret:create`), o'z serverimiz uchun
`SENTRY_URL=https://errors.zornavo.com/`. `EXPO_PUBLIC_SENTRY_RELEASE` ni build versiyasi bilan moslang (masalan
`zornavo-mobile@0.1.0+<build>`). Metro debug-id'lari uchun `metro.config.js` da `getSentryExpoConfig` ixtiyoriy
(hozircha yoqilmagan — standart Expo metro sozlamasi).

### Tekshirish

DSN'ni lokal GlitchTip'ga qo'ying va API'da 500 chaqiring (masalan DB to'xtatilganda) — hodisada `request.data`,
cookie, Authorization yo'qligini, `user` da faqat `id` borligini tekshiring. 4xx (masalan noto'g'ri OTP) yuborilmasligi kerak.
