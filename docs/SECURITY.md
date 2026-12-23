# Zornavo API — xavfsizlik

Bu hujjat `apps/api` dagi himoya choralarini tavsiflaydi. Infratuzilma (Cloudflare, Traefik, server, sirlar,
backup) — `infra/SECURITY.md`.

## 1. Autentifikatsiya

| Usul | Amalga oshirish |
| --- | --- |
| Telefon OTP | 6 xonali kod (`crypto.randomInt`), bazada faqat **HMAC-SHA256** (`OTP_SECRET`, `phone:purpose:code`), 5 daqiqa, bir martalik, yangi kod eskisini bekor qiladi. Taqqoslash — doimiy vaqtli (`timingSafeEqual`) |
| Email + parol | **argon2id** (m=19 MiB, t=2, p=1 — OWASP). Noma'lum email, noto'g'ri parol va bloklangan holat — **bir xil javob** (`401 INVALID_CREDENTIALS`, "soxta" argon2 tekshiruvi bilan). Blok asosan **(email, IP) juftligi** bo'yicha (`password_max_failed_attempts`, eksponensial) — begona IP'dan urinishlar egasini bloklay olmaydi (lockout DoS yo'q); akkaunt bo'yicha umumiy blok faqat 4× chegarada (taqsimlangan hujum). **Ro'yxatdan o'tish** javobi doim `202 {status:'accepted'}` va sessiya ochmaydi — klient keyin `/auth/email/login` chaqiradi; email band bo'lsa akkaunt yaratilmaydi, egasiga xavfsizlik xabari (`notifications.security.register_attempt_existing_email`) yuboriladi |
| Google | ID token `google-auth-library` bilan imzo, `aud` (`GOOGLE_CLIENT_IDS`), `iss`, muddat tekshiriladi; email bo'yicha avtomatik bog'lanmaydi (akkauntni egallashga qarshi) |
| Telegram | Login Widget: `HMAC-SHA256(data_check_string, SHA256(bot_token))`, doimiy vaqtli taqqoslash, `auth_date` **10 daqiqadan** eski yoki kelajakda bo'lsa rad; ishlatilgan `hash` Redis'da (`tg:used:<hash>`, NX) — qayta yuborish `TELEGRAM_AUTH_REPLAYED` |

### OTP suiiste'moliga qarshi

- Faqat ruxsat etilgan prefikslar (`otp_allowed_phone_prefixes`, standart `+998`), zod sxemada ham `+998XXXXXXXXX`.
- Cheklovlar (Redis, sozlanadi `otp_limits`): telefon — 1/daqiqa, 5/soat, 10/kun; IP — 20/soat;
  qurilma (`X-Device-Id`) — 5/soat. Global `@nestjs/throttler` + Traefik rate limit qo'shimcha.
- 5 ta noto'g'ri kod → kod bekor, raqam **eksponensial blok** (2ⁿ daqiqa, maks. 24 soat).
- Cloudflare **Turnstile**: `otp_captcha_mode` = `off` | `auto` (IP bo'yicha chegara oshganda) | `always`.
  Token **so'rov tanasida** `captchaToken` maydonida yuboriladi (sarlavhada emas). `TURNSTILE_SECRET_KEY` bo'sh bo'lsa
  captcha o'chiq: productionda ishga tushishda `ALERT` ogohlantirishi va `zornavo_turnstile_enabled 0` metrikasi.
- **Qurilma**: `X-Device-Id` (`AUTH_HEADERS.deviceId`) bo'lsa qurilma bo'yicha cheklov; bloklangan qurilma
  ID'siga SMS yuborilmaydi (`DEVICE_BLOCKED`). Sarlavha yo'q — qurilma **noma'lum**: telefon/IP cheklovlari
  ishlaydi, bloklangan qurilmasi bor akkaunt esa sarlavhasiz kira olmaydi (`DEVICE_ID_REQUIRED`) — sarlavhani
  tashlab yuborish blokni chetlab o'tmaydi.
- **Kunlik global SMS budjeti** (`sms_daily_budget`): 80% da ogohlantirish, oshsa yuborish to'xtaydi
  (`SMS_BUDGET_EXCEEDED`) va ALERT logi. **`0` — hech narsa yuborilmaydi** (favqulodda to'xtatish, cheksiz emas).
  `otp_limits` qiymatlari chegaralangan (masalan telefon ≤ 3/daq., ≤ 20/soat, IP ≤ 500/soat) — sozlama orqali
  cheklovlarni amalda o'chirib bo'lmaydi. Bu sozlamalar to'rt ko'z orqali o'zgaradi (4-bo'lim). SMS hisoblagichi Prometheus'da (`zornavo_sms_attempts_total`).
- Javob har doim bir xil (`{sent, retryAfterSec, expiresInSec}`) — raqam ro'yxatdan o'tganmi, bilinmaydi.
- SMS loglarida kod `******` bilan almashtiriladi, telefon maskalanadi.

## 2. Tokenlar va sessiyalar

- **Access JWT**: HS256, 15 daqiqa, `iss=zornavo-api`, `aud=zornavo`, `typ=access`; claim'lar: `sub`, `sid`,
  `roles`, `mfa`, `mfae`, `tv` (foydalanuvchining `tokenVersion`i).
- **Bekor qilish** (`RevocationService`), har so'rovda `JwtAuthGuard`:
  - sessiya: `sess:revoked:<sid>` (Redis; Redis ishlamasa — DB `sessions.revoked_at`);
  - foydalanuvchi: JWT'dagi `tv` joriy `users.token_version` ga teng bo'lishi shart (Redis kesh `user:tv:<id>`,
    5 daq.; kesh bo'lmasa yoki Redis ishlamasa — DB). `tokenVersion` oshiriladi: blok (`POST /admin/users/:id/block`),
    to'liq ban (`.../bans`, `scope=full`), akkauntni o'chirish/anonimlashtirish (`UsersService.anonymize`).
  - **Fail closed**: bekor qilish belgisi Redis'ga yozilmasa so'rov `503 REVOCATION_UNAVAILABLE` bilan tugaydi
    (avval Redis, keyin DB — "bekor qilindi" deb yolg'on javob berilmaydi; qayta urinish xavfsiz).
- **Refresh token**: `<sessionId>.<256-bit tasodifiy>`; bazada `sha256(JWT_REFRESH_SECRET:secret)`.
  Har refresh'da **rotatsiya** (shartli `UPDATE ... WHERE hash = eski`), **eski token qayta ishlatilsa —
  butun sessiya bekor** (`REFRESH_TOKEN_REUSED`, audit/log). Parallel ikki refresh: bittasi o'tadi.
- **Cookie/sarlavha nomlari** — yagona kelishuv `@zornavo/shared` (`packages/shared/src/auth-contract.ts`):
  `AUTH_COOKIES` (`zv_at`, `zv_rt`, `zv_csrf`), `AUTH_HEADERS` (`x-csrf-token`, `x-auth-transport`, `x-device-id`,
  `x-request-id`), `AUTH_TRANSPORT_COOKIE` (`cookie`). API (`auth-cookies.ts`) faqat shulardan foydalanadi.
- **Web** (zornavo.com, artist/leybl/admin): `X-Auth-Transport: cookie` → tokenlar faqat cookie'da:
  `zv_at` (httpOnly, path `/`), `zv_rt` (httpOnly, path `/auth`), `Secure`, `SameSite=Lax`,
  `Domain=.zornavo.com` (`COOKIE_DOMAIN`). JavaScript tokenni ko'rmaydi (XSS bilan o'g'irlab bo'lmaydi).
- **CSRF — sessiyaga bog'langan**: token = `base64url(HMAC-SHA256(k, "zv-csrf:v1:" + sid))`, `k` serverdagi
  maxfiy kalitdan olinadi. `zv_csrf` cookie (JS o'qiydi) va `X-CSRF-Token` sarlavhasi ikkalasi ham **joriy
  sessiya** (access token `sid`, refresh/logout'da refresh cookie'dagi sessiya) tokeniga teng bo'lishi shart.
  Boshqa subdomendan "tashlangan" cookie yoki boshqa sessiyaning tokeni ishlamaydi. Token sessiya davomida
  o'zgarmaydi (refresh'dan keyin ham), login/refresh javobida `csrfToken` sifatida ham qaytadi.
  Bearer so'rovlarga CSRF kerak emas (brauzer avtomatik yubormaydi).
- **Admin cookie doirasi (ixtiyoriy)**: `ADMIN_API_HOST` (masalan `admin-api.zornavo.com`) ga kelgan so'rovlar
  uchun cookie domeni `ADMIN_COOKIE_DOMAIN`; bo'sh bo'lsa **host-only** va (Secure) `__Host-zv_at`, `__Host-zv_csrf`,
  `__Secure-zv_rt` (path `/auth`) — boshqa subdomen ularni o'rnata ham, o'qiy ham olmaydi; asosiy domen
  cookie'lari admin hostda qabul qilinmaydi.
- **Mobil**: `Authorization: Bearer`, refresh token qurilmaning xavfsiz omborida (Keychain/Keystore).
- Sessiyalar ro'yxati, bittasini yoki barchasini bekor qilish; boshqa foydalanuvchi sessiyasi — 404.
- Bloklangan akkaunt / to'liq ban: sessiyalar va access tokenlar darhol bekor (yuqoriga qarang); refresh'da ham tekshiriladi.

## 3. 2FA va step-up

- **TOTP** (RFC 6238, otplib), secret AES-256-GCM bilan shifrlangan (AAD = factor ID), bir xil vaqt qadamini
  qayta ishlatish taqiqlangan (`lastUsedStep`). 10 ta zaxira kod (`xxxx-xxxx`), sha256 xesh, bir martalik.
- **Xodimlar (`staff` roli) uchun majburiy**: sessiyada `mfa` belgisi bo'lmasa (yoki 12 soatdan eski)
  himoyalangan marshrutlar `MFA_REQUIRED` qaytaradi; xodim 2FA'ni o'chira olmaydi. Artist/leybl uchun
  ixtiyoriy — yoqilgan bo'lsa rolli marshrutlarda talab qilinadi.
- **Omil qo'shish/almashtirish** (`/auth/mfa/totp/setup`, `/confirm`) — qayta ro'yxatdan o'tkazish orqali 2FA'ni
  chetlab o'tishga qarshi:
  - tasdiqlangan omil **bor**: sessiya 2FA bilan tasdiqlangan (DB `mfa_verified_at`, 12 soat) **va** so'nggi
    5 daqiqada step-up (`STEP_UP_REQUIRED`); eski omil faqat shunda va yangi kod to'g'ri bo'lganda o'chiriladi,
    boshqa sessiyalar bekor qilinadi;
  - omil **yo'q**, xodim: admin bergan **bir martalik enrolment tokeni** (`POST /admin/users/:id/mfa-enrolment-token`,
    `admins.manage` + step-up, o'ziga berib bo'lmaydi, 24 soat, Redis'da faqat xeshi) — `enrolmentToken` so'rov
    tanasida. **Bootstrap**: tizimda hali birorta xodimda 2FA bo'lmasa (birinchi super admin) — birinchi omil
    bilan step-up yetarli;
  - omil yo'q, oddiy foydalanuvchi: qo'shimcha shart yo'q (ixtiyoriy 2FA).
  - `confirm` sessiyani **2FA bilan tasdiqlangan / qayta tasdiqlangan deb belgilamaydi** (avvalgi holat saqlanadi):
    birinchi marta yoqilganda klient keyingi TOTP kodi bilan `/auth/mfa/verify` chaqiradi.
  - Har bir o'zgarish: audit (`auth.mfa.enable|replace|disable|recovery_codes|enrolment_token.issue`) va
    foydalanuvchiga xavfsizlik bildirishnomasi (`notifications.security.*`, in-app + email/push navbati).
- **Step-up** (`@StepUp(maxAgeSec)`): xavfli amallar (sozlamalar, **kirish usulini bog'lash** — telefon so'rovi va
  tasdig'i, email, Google, Telegram — yoki o'chirish, zaxira kodlar, 2FA o'chirish, to'rt ko'z qarori; keyin —
  payout, rekvizitlar) so'nggi N daqiqada qayta tasdiqlashni talab qiladi (`sessions.reauthenticatedAt`).
  2FA yoqilgan foydalanuvchi uchun step-up marshrutlari 2FA tasdiqlangan sessiyani ham talab qiladi. Xodim va
  2FA yoqilganlar faqat TOTP/zaxira kod bilan; boshqalar parol, TOTP yoki SMS.
- **Step-up sessiyaga asoslangan** (`sessions.reauthenticated_at`): alohida `X-Step-Up-Token` sarlavhasi
  **yo'q**. Klient `403 STEP_UP_REQUIRED` olsa `/auth/step-up` (yoki `/auth/step-up/sms` + `/auth/step-up`) ni
  chaqiradi va asl so'rovni **xuddi shu sessiya** bilan qaytaradi.
- **Bog'lash**: telefon bog'lash OTP kodi so'ragan foydalanuvchiga bog'langan (`otp_codes.user_id === user.id`);
  har yangi kirish usuli — audit `auth.identity.link` va bildirishnoma `notifications.security.login_method_linked`.

## 4. Avtorizatsiya (RBAC + egalik)

- Global guard tartibi: Throttler → JWT (standart **hamma marshrut yopiq**, `@Public()` bilan ochiladi) →
  CSRF → Roles/MFA/Step-up → Maintenance.
- Rollar: `listener`, `artist`, `label_member`, `staff`. `staff` — faqat admin panelga kirish belgisi.
  **Admin vakolatlari faqat AdminRole + Permission orqali**: `@RequirePermission('settings.manage')` →
  `staff` roli + 2FA tasdiqlangan sessiya + tayinlangan admin rolida shu ruxsat (yoki `grantsAll` — super admin).
  Ruxsat 2FA'dan keyin tekshiriladi. `PermissionService` ruxsatlarni Redis'da 30 s keshlaydi va JWT'ga
  yozmaydi — olib tashlangan ruxsat token muddatini kutmaydi (`invalidate(userId)`).
- `PolicyService` ham xodimlar uchun ruxsat kodlarini ishlatadi (`catalog.read` — ko'rish/statistika,
  `catalog.write` — tahrir, `billing.read`/`royalty.calculate` — daromad) va 2FA'siz sessiyada xodim
  vakolatini bermaydi.
- **Egalik tekshiruvi markazlashgan** — `PolicyService` (`assertArtist`, `assertLabel`, `assertContent`):
  artist a'zosi roli, leybl roli (`viewer < manager < owner`), `label_artists` ruxsatlari, huquq egasi.
  Artist bir nechta leyblda bo'lishi mumkin: leybl relizi bo'yicha ruxsat **o'sha relizning egasi bo'lgan
  leybl** bog'lanishidan olinadi; leybl a'zosi artistning o'z relizlari daromadini ko'rmaydi.
  Rad etilsa **404** — obyekt mavjudligi oshkor bo'lmaydi. IDOR testlari: `test/policy.e2e-spec.ts`,
  sessiyalar uchun `test/auth.e2e-spec.ts`.
- **To'rt ko'z** (`approval_requests`, `FOUR_EYES_ACTIONS`): sezgir sozlamalar ro'yxati aniq
  (`FOUR_EYES_SETTING_KEYS`, `src/settings/settings.registry.ts`): `sms_daily_budget`, `sms_providers_order`,
  `otp_captcha_mode`, `otp_captcha_ip_threshold`, `otp_limits`, `otp_allowed_phone_prefixes`,
  `password_max_failed_attempts`, `free_skip_limit_per_hour`, `ad_frequency_tracks`, `ads_enabled`, `all_free_mode`,
  `platform_share_bps`, `payout_min_amount_minor`, `subscription_grace_days`. `PUT /admin/settings/:key` ular uchun
  darhol qo'llamaydi: qiymat tekshiriladi va `202 {approvalRequired, approvalRequest}` (72 soat amal qiladi).
  `GET /admin/approval-requests`, `POST /admin/approval-requests/:id/approve|reject` (`settings.manage` + step-up +
  audit): so'rovchi o'zini tasdiqlay olmaydi (`FOUR_EYES_SELF`; DB CHECK `approved_by_id <> requested_by_id`),
  qaror atomar (faqat `pending`), tasdiqlangach amal bajariladi (`executed` / `failed` + `execution_error`).
  Hozircha faqat `settings.update` ijro etiladi; qolgan amallar endpointlari bilan qo'shiladi.
- Admin panel uchun qo'shimcha: moslashuvchan admin rollari (`admin_roles`/`permissions`), IP allowlist,
  impersonation jurnali — sxemada tayyor.

## 5. Ma'lumotlarni himoya qilish

- **Maydon shifrlash**: AES-256-GCM, har qiymat uchun tasodifiy 96-bit IV, **to'liq 16 baytli** autentifikatsiya
  tegi (`authTagLength: 16` + uzunlik tekshiruvi — qisqartirilgan teg rad etiladi; TOTP secret va hamkorlik
  arizasi ham shu servis orqali), ixtiyoriy
  AAD (qator ID — shifrmatnni boshqa qatorga ko'chirib bo'lmaydi). Format `v<ver>:<iv>:<tag>:<ct>`.
  Kalitlar `FIELD_ENCRYPTION_KEYS=1:<b64>,2:<b64>`, faol — `FIELD_ENCRYPTION_ACTIVE_VERSION`.
  **Rotatsiya**: yangi kalitni qo'shib faol qiling → eski qiymatlar o'qilaveradi, `needsRotation()` bo'yicha
  fon job qayta shifrlaydi → eski kalitni olib tashlang. Shifrlanadi: TOTP secret, to'lov tokeni,
  payout rekvizitlari, HLS kalitlari, hamkorlik arizasining shaxsiy maydonlari (`partner_applications.payloadEnc`,
  zod sxema bilan tekshiriladi, AAD = ariza id).
- **Maxfiy hujjatlar** (KYC/ariza hujjatlari, da'vo dalillari, shartnoma PDF'lari, ma'lumot eksportlari) —
  alohida bucket `S3_BUCKET_PRIVATE_LOCAL` va alohida endpoint/kalitlar (`S3_PRIVATE_*`, O'zbekistondagi saqlash
  uchun). CDN orqali berilmaydi. Productionda `S3_PRIVATE_ENDPOINT` berilmasa ogohlantirish logga yoziladi
  (infra sozlangach env tekshiruvida majburiy qilinadi).
- **Anonimlashtirish**: akkaunt o'chirilganda telefon/email/username NULL, `auth_identities`, 2FA, push
  tokenlar o'chiriladi, sessiyalar bekor; unikal indekslar partial (`WHERE deleted_at IS NULL`) — qiymatlar bo'shaydi.
- **Saqlash muddatlari**: OTP 7 kun, SMS loglari 90 kun, to'lov xom payload'i 1 yildan keyin tozalanadi,
  bildirishnomalar 90 kun (jadval: `docs/DB.md` 5a).
- **Log redaction** (pino): `authorization`, `cookie`, `set-cookie`, parollar, tokenlar, OTP kodlari,
  `secret`, `*Enc`; so'rov tanasi logga yozilmaydi; telefon/email maskalanadi.
- **Production'da stack trace va 5xx matni klientga chiqmaydi** (`Ichki xatolik`); xato formati doim
  `{statusCode, code, message, details?}`.
- **Env tekshiruvi** (zod, `src/config/env.schema.ts`): productionda sirlar ≥ 32 belgi va har xil,
  **ma'lum dev/namuna qiymatlari rad** (`KNOWN_DEV_VALUES`: `.env.example` dagi `FIELD_ENCRYPTION_KEYS`, JWT/OTP/CDN
  sirlari, `MEILI_MASTER_KEY`, MinIO `zornavo-dev-secret`/`minioadmin`, test sirlari; hamda `change-me`/`example`
  ko'rinishidagi har qanday qiymat), `COOKIE_SECURE=true`, mock SMS taqiqlangan, `METRICS_TOKEN` ≥ 32 belgi,
  Swagger o'chiq (`SWAGGER_ALLOW_IN_PROD=true` bo'lmasa), `TRUST_PROXY=true` bo'lsa `TRUSTED_PROXY_CIDRS` majburiy —
  aks holda ilova ishga tushmaydi.

## 6. Media

- Yuklash — **presigned PUT** (R2), imzoga `Content-Type` va `Content-Length` kiritilgan, qisqa TTL
  (`UPLOAD_URL_TTL_SEC`, 10 daq.), maqsad bo'yicha MIME va hajm cheklovi (`media/upload-policy.ts`),
  fayl nomi tozalanadi, kalit serverda yaratiladi. `complete` da `HEAD` bilan hajm tekshiriladi.
- **TODO (worker)**: haqiqiy fayl turini tekshirish (magic bytes / ffprobe), antivirus, rasm metama'lumotini
  tozalash (EXIF), audio fingerprint — fayl `uploaded → processing → ready` bo'lgandagina ishlatiladi.
- Tinglash — **imzolangan CDN havolalari** (HMAC `CDN_SIGNING_SECRET`, `exp`, prefiks; Cloudflare Worker
  tekshiradi), TTL `MEDIA_URL_TTL_SEC` (standart 300 s). Sifat obuna bo'yicha (`EntitlementService`).
  Klientlar havolani uzoq saqlamaydi: mobil navbatda havola faqat joriy + keyingi 2 trek uchun olinadi va keyingi trek
  havolasi joriy trek tugashiga 30 s qolganda kerak bo'lsa yangilanadi (`apps/mobile/src/lib/streamUrls.ts`,
  `features/streamRefresh.ts`); web va mobil CDN 401/403 (muddati o'tgan imzo) yoki uzoq pauzadan keyin havolani qayta
  imzolab joriy pozitsiyadan bir marta takrorlaydi (TTL'ni uzaytirish shart emas).
- Lyrics yuklash faqat `text/plain`, `text/x-lrc`, `application/x-lrc` (`application/octet-stream` qabul qilinmaydi).
- **HLS kalit endpointi** `GET /media/keys/:id` — autentifikatsiya + huquq (premium/offline) tekshiruvi,
  `Cache-Control: no-store`.

## 7. To'lovlar (sxema tayyor, endpointlar keyingi bosqich)

- Webhook'lar: provayder imzosi (Payme Basic auth, Click `sign_string` MD5, Uzum HMAC) **har doim**
  tekshiriladi, IP allowlist, xom payload `payment_events` da saqlanadi.
- **Idempotentlik**: `idempotency_keys` (kalit + so'rov xeshi + saqlangan javob) — takroriy webhook yoki
  mijoz so'rovi ikki marta pul yechmaydi.
- Karta ma'lumotlari saqlanmaydi — faqat provayder tokeni (shifrlangan), oxirgi 4 raqam, brend.

## 8. Tarmoq va HTTP

- `@fastify/helmet`: qat'iy CSP (`default-src 'none'`, `frame-ancestors 'none'`), `nosniff`,
  `Referrer-Policy: no-referrer`, HSTS (prod). Swagger UI uchun `'unsafe-inline'` CSP **faqat `/docs`** yo'lida.
- **CORS**: faqat `CORS_ORIGINS` ro'yxati, `credentials: true`, ruxsat etilgan sarlavhalar aniq ro'yxat.
- Body limit (`BODY_LIMIT_BYTES`, 1 MB — fayllar API orqali o'tmaydi).
- Global throttling (Redis, 120/daq. IP bo'yicha) + sezgir marshrutlarda qattiqroq (`@Throttle`).
- **Klient IP**: `CF-Connecting-IP` (va X-Forwarded-For) faqat `TRUST_PROXY=true` **va** so'rov bevosita
  `TRUSTED_PROXY_CIDRS` dagi manzildan (Traefik) kelganda ishlatiladi; aks holda soket manzili — sarlavhani
  soxtalashtirib (yoki proksini chetlab to'g'ridan-to'g'ri ulanib) rate limit'ni chetlab bo'lmaydi.
  IP cheklovlar, audit va sessiyalarda shu qiymat.
- `/metrics` (Prometheus) va `/health/details` — proksi orqali kelgan so'rovlarga (X-Forwarded-For /
  CF-Connecting-IP / X-Real-IP bor) 404; `Authorization: Bearer <METRICS_TOKEN>` (productionda majburiy, ≥ 32).
  Ommaviy `/health` faqat `{status}` qaytaradi. Swagger (`/docs`) standart o'chiq; productionda faqat
  `SWAGGER_ALLOW_IN_PROD=true` bilan.
- Redis parol bilan (`REDIS_URL=redis://:<pw>@redis:6379`), `noeviction` — API yozadigan barcha kalitlar TTL bilan.

## 9. Audit

- `@Audit(action)` dekoratori + global interceptor: aktyor, amal, obyekt, IP, UA, requestId, tana.
  Auth hodisalari (identity bog'lash/o'chirish, 2FA) servisdan yoziladi.
- **Redaksiya**: `audit_logs.before/after/meta` va `entity_changes.diff` faqat `redactAuditPayload`
  (`src/audit/redact.ts`) dan o'tib yoziladi — ID'lar va maskalangan qiymatlar; parol, token, OTP, `...Enc`,
  karta/hisob raqami, PINFL/STIR, xom payload olib tashlanadi; ism/manzil/IP `[redacted]`. Unit test bor.
- `audit_logs`, `ledger_entries`, `moderation_decisions`, `royalty_track_totals` — **append-only** (DB trigger
  UPDATE/DELETE'ni rad etadi); `track_rights_splits` — faqat oynani yopish; `contract_signatures` — o'chirilmaydi;
  e'lon qilingan shartnoma versiyasi va matni o'zgarmaydi.
- Audit jurnalini `audit.read` ruxsati borlar o'qiydi (`GET /admin/audit-logs`).

## 10. Bog'liqliklar va tekshiruvlar

- `pnpm --filter @zornavo/api audit:deps` — `pnpm audit --prod --audit-level=high`. CI'da Dependabot,
  CodeQL, gitleaks (`.github/`).
- Testlar: OTP (xesh, bir martalik, blok, cheklovlar, captcha), SMS failover, Telegram imzo, refresh
  rotatsiya/qayta ishlatish, maydon shifrlash, klient IP, IDOR (shu jumladan ko'p leybl), admin ruxsatlari,
  cookie+CSRF, 2FA/step-up, audit append-only va redaksiya, DB invariantlari (`test/schema.e2e-spec.ts`).
  Xavfsizlik auditi regression'lari: `test/security.e2e-spec.ts` (2FA qayta ro'yxatdan o'tkazish PoC, bog'lash +
  step-up, to'rt ko'z, sessiyaga bog'langan CSRF, tokenVersion bekor qilish, email enumeration/lockout, qurilma
  bloki, Telegram replay), `test/config.e2e-spec.ts` (Swagger CSP doirasi, admin `__Host-` cookie'lar),
  unit: `env.schema.spec.ts`, `settings.registry.spec.ts`, GCM teg uzunligi, revoke fail-closed.
- **Bog'liqliklar**: `prisma` CLI — devDependency; runtime image'da CLI yo'q (Dockerfile `migrate` target'i
  migratsiya uchun). `zod` 3.x da ma'lum advisory (oversized collection, tuzatilgan versiya faqat 4.6.6+) —
  4.x drop-in emas (barcha ilovalar `packages/shared` orqali), shuning uchun hozircha 3.25.x qoldirilgan;
  so'rov tanasi `BODY_LIMIT_BYTES` (1 MB) bilan cheklangan.

## 11. Ma'lum cheklovlar / keyingi ishlar

- Email tasdiqlash (verification link) va parolni tiklash oqimi hali yo'q (email bilan ro'yxatdan o'tish
  hozircha tasdiqlanmagan email bilan).
- Apple Sign In yo'q.
- Fayl turini haqiqiy tekshirish — worker vazifasi (6-bo'lim).
- E-IMZO integratsiyasi — keyingi bosqich (sxemada maydonlar bor).
- JWT kaliti HS256 (bitta xizmat). Boshqa xizmatlar tokenni tekshirishi kerak bo'lsa — EdDSA/RS256 + JWKS.
- **Tavsiya etilgan production topologiyasi (follow-up)**: admin API alohida hostda (`admin-api.zornavo.com`,
  alohida Traefik router), `ADMIN_API_HOST` shu host, `ADMIN_COOKIE_DOMAIN` bo'sh (host-only `__Host-` cookie'lar),
  shu host uchun CORS faqat `https://admin.zornavo.com`, ixtiyoriy IP allowlist; asosiy API'da `/admin/*`
  marshrutlarini proksi darajasida yopish. Hozir admin endpointlari asosiy API'da (`COOKIE_DOMAIN=.zornavo.com`).
- Xodimning 2FA qurilmasi yo'qolganda admin tomonidan omilni tiklash (reset) oqimi hali yo'q — hozircha DB orqali
  (audit bilan) qo'lda; keyin to'rt ko'z amali sifatida qo'shiladi.
- Xavfsizlik bildirishnomalari `notifications` + `notification_deliveries (pending)` ga yoziladi; email/push
  yetkazish — worker vazifasi.
