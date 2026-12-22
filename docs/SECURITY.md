# Zornavo API — xavfsizlik

Bu hujjat `apps/api` dagi himoya choralarini tavsiflaydi. Infratuzilma (Cloudflare, Traefik, server, sirlar,
backup) — `infra/SECURITY.md`.

## 1. Autentifikatsiya

| Usul | Amalga oshirish |
| --- | --- |
| Telefon OTP | 6 xonali kod (`crypto.randomInt`), bazada faqat **HMAC-SHA256** (`OTP_SECRET`, `phone:purpose:code`), 5 daqiqa, bir martalik, yangi kod eskisini bekor qiladi. Taqqoslash — doimiy vaqtli (`timingSafeEqual`) |
| Email + parol | **argon2id** (m=19 MiB, t=2, p=1 — OWASP), noto'g'ri urinishlar soni bo'yicha blok, mavjud bo'lmagan email uchun ham "soxta" tekshiruv (vaqt bo'yicha enumeration yo'q), xato xabari bir xil (`INVALID_CREDENTIALS`) |
| Google | ID token `google-auth-library` bilan imzo, `aud` (`GOOGLE_CLIENT_IDS`), `iss`, muddat tekshiriladi; email bo'yicha avtomatik bog'lanmaydi (akkauntni egallashga qarshi) |
| Telegram | Login Widget: `HMAC-SHA256(data_check_string, SHA256(bot_token))`, doimiy vaqtli taqqoslash, `auth_date` 1 kundan eski yoki kelajakda bo'lsa rad |

### OTP suiiste'moliga qarshi

- Faqat ruxsat etilgan prefikslar (`otp_allowed_phone_prefixes`, standart `+998`), zod sxemada ham `+998XXXXXXXXX`.
- Cheklovlar (Redis, sozlanadi `otp_limits`): telefon — 1/daqiqa, 5/soat, 10/kun; IP — 20/soat;
  qurilma (`X-Device-Id`) — 5/soat. Global `@nestjs/throttler` + Traefik rate limit qo'shimcha.
- 5 ta noto'g'ri kod → kod bekor, raqam **eksponensial blok** (2ⁿ daqiqa, maks. 24 soat).
- Cloudflare **Turnstile**: `otp_captcha_mode` = `off` | `auto` (IP bo'yicha chegara oshganda) | `always`.
- **Kunlik global SMS budjeti** (`sms_daily_budget`): 80% da ogohlantirish, oshsa yuborish to'xtaydi
  (`SMS_BUDGET_EXCEEDED`) va ALERT logi. SMS hisoblagichi Prometheus'da (`zornavo_sms_attempts_total`).
- Javob har doim bir xil (`{sent, retryAfterSec, expiresInSec}`) — raqam ro'yxatdan o'tganmi, bilinmaydi.
- SMS loglarida kod `******` bilan almashtiriladi, telefon maskalanadi.

## 2. Tokenlar va sessiyalar

- **Access JWT**: HS256, 15 daqiqa, `iss=zornavo-api`, `aud=zornavo`, `typ=access`; claim'lar: `sub`, `sid`,
  `roles`, `mfa`. Har so'rovda sessiya bekor qilinganmi — Redis (`sess:revoked:<sid>`), bo'lmasa DB.
- **Refresh token**: `<sessionId>.<256-bit tasodifiy>`; bazada `sha256(JWT_REFRESH_SECRET:secret)`.
  Har refresh'da **rotatsiya** (shartli `UPDATE ... WHERE hash = eski`), **eski token qayta ishlatilsa —
  butun sessiya bekor** (`REFRESH_TOKEN_REUSED`, audit/log). Parallel ikki refresh: bittasi o'tadi.
- **Web** (zornavo.com, artist/leybl/admin): `X-Auth-Transport: cookie` → tokenlar faqat cookie'da:
  `zv_at` (httpOnly, path `/`), `zv_rt` (httpOnly, path `/auth`), `Secure`, `SameSite=Lax`,
  `Domain=.zornavo.com` (`COOKIE_DOMAIN`). JavaScript tokenni ko'rmaydi (XSS bilan o'g'irlab bo'lmaydi).
- **CSRF**: double-submit — o'qiladigan `zv_csrf` cookie va `X-CSRF-Token` sarlavhasi teng bo'lishi shart
  (cookie bilan autentifikatsiya qilingan har bir holat o'zgartiruvchi so'rov va refresh uchun). Bearer
  so'rovlarga CSRF kerak emas (brauzer avtomatik yubormaydi).
- **Mobil**: `Authorization: Bearer`, refresh token qurilmaning xavfsiz omborida (Keychain/Keystore).
- Sessiyalar ro'yxati, bittasini yoki barchasini bekor qilish; boshqa foydalanuvchi sessiyasi — 404.
- Bloklangan akkaunt / to'liq ban: refresh'da sessiya bekor qilinadi.

## 3. 2FA va step-up

- **TOTP** (RFC 6238, otplib), secret AES-256-GCM bilan shifrlangan (AAD = factor ID), bir xil vaqt qadamini
  qayta ishlatish taqiqlangan (`lastUsedStep`). 10 ta zaxira kod (`xxxx-xxxx`), sha256 xesh, bir martalik.
- **Xodimlar (`staff` roli) uchun majburiy**: sessiyada `mfa` belgisi bo'lmasa (yoki 12 soatdan eski)
  himoyalangan marshrutlar `MFA_REQUIRED` qaytaradi; xodim 2FA'ni o'chira olmaydi. Artist/leybl uchun
  ixtiyoriy — yoqilgan bo'lsa rolli marshrutlarda talab qilinadi.
- **Step-up** (`@StepUp(maxAgeSec)`): xavfli amallar (sozlamalar, identity bog'lash/o'chirish, zaxira kodlar,
  2FA o'chirish; keyin — payout, rekvizitlar) so'nggi N daqiqada qayta tasdiqlashni talab qiladi
  (`sessions.reauthenticatedAt`). Xodim faqat TOTP/zaxira kod bilan; boshqalar parol, TOTP yoki SMS.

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
- Admin panel uchun qo'shimcha: moslashuvchan admin rollari (`admin_roles`/`permissions`), IP allowlist,
  impersonation jurnali, to'rt ko'z tasdig'i (`approval_requests`) — sxemada tayyor.

## 5. Ma'lumotlarni himoya qilish

- **Maydon shifrlash**: AES-256-GCM, har qiymat uchun tasodifiy 96-bit IV, autentifikatsiya tegi, ixtiyoriy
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
- **Env tekshiruvi** (zod): productionda sirlar ≥ 32 belgi va `change-me` emas, `COOKIE_SECURE=true`,
  mock SMS taqiqlangan — aks holda ilova ishga tushmaydi.

## 6. Media

- Yuklash — **presigned PUT** (R2), imzoga `Content-Type` va `Content-Length` kiritilgan, qisqa TTL
  (`UPLOAD_URL_TTL_SEC`, 10 daq.), maqsad bo'yicha MIME va hajm cheklovi (`media/upload-policy.ts`),
  fayl nomi tozalanadi, kalit serverda yaratiladi. `complete` da `HEAD` bilan hajm tekshiriladi.
- **TODO (worker)**: haqiqiy fayl turini tekshirish (magic bytes / ffprobe), antivirus, rasm metama'lumotini
  tozalash (EXIF), audio fingerprint — fayl `uploaded → processing → ready` bo'lgandagina ishlatiladi.
- Tinglash — **imzolangan CDN havolalari** (HMAC `CDN_SIGNING_SECRET`, `exp`, prefiks; Cloudflare Worker
  tekshiradi), TTL `MEDIA_URL_TTL_SEC`. Sifat obuna bo'yicha (`EntitlementService`).
- **HLS kalit endpointi** `GET /media/keys/:id` — autentifikatsiya + huquq (premium/offline) tekshiruvi,
  `Cache-Control: no-store`.

## 7. To'lovlar (sxema tayyor, endpointlar keyingi bosqich)

- Webhook'lar: provayder imzosi (Payme Basic auth, Click `sign_string` MD5, Uzum HMAC) **har doim**
  tekshiriladi, IP allowlist, xom payload `payment_events` da saqlanadi.
- **Idempotentlik**: `idempotency_keys` (kalit + so'rov xeshi + saqlangan javob) — takroriy webhook yoki
  mijoz so'rovi ikki marta pul yechmaydi.
- Karta ma'lumotlari saqlanmaydi — faqat provayder tokeni (shifrlangan), oxirgi 4 raqam, brend.

## 8. Tarmoq va HTTP

- `@fastify/helmet`: CSP, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer`, HSTS (prod).
- **CORS**: faqat `CORS_ORIGINS` ro'yxati, `credentials: true`, ruxsat etilgan sarlavhalar aniq ro'yxat.
- Body limit (`BODY_LIMIT_BYTES`, 1 MB — fayllar API orqali o'tmaydi).
- Global throttling (Redis, 120/daq. IP bo'yicha) + sezgir marshrutlarda qattiqroq (`@Throttle`).
- **Klient IP**: `TRUST_PROXY=true` bo'lgandagina `CF-Connecting-IP` ishlatiladi (faqat Cloudflare → Traefik
  ortida; to'g'ridan-to'g'ri kirish firewall'da yopiq). Aks holda soket manzili — sarlavhani soxtalashtirib
  rate limit'ni chetlab bo'lmaydi. IP cheklovlar, audit va sessiyalarda shu qiymat.
- `/metrics` (Prometheus) — proksi orqali kelgan so'rovlarga (X-Forwarded-For / CF-Connecting-IP bor)
  404; ixtiyoriy `METRICS_TOKEN`. Swagger (`/docs`) prod'da `SWAGGER_ENABLED=false` bilan o'chiriladi.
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

## 11. Ma'lum cheklovlar / keyingi ishlar

- Email tasdiqlash (verification link) va parolni tiklash oqimi hali yo'q (email bilan ro'yxatdan o'tish
  hozircha tasdiqlanmagan email bilan).
- Apple Sign In yo'q.
- Fayl turini haqiqiy tekshirish — worker vazifasi (6-bo'lim).
- E-IMZO integratsiyasi — keyingi bosqich (sxemada maydonlar bor).
- JWT kaliti HS256 (bitta xizmat). Boshqa xizmatlar tokenni tekshirishi kerak bo'lsa — EdDSA/RS256 + JWKS.
