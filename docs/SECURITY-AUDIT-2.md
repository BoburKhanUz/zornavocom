# Zornavo — ikkinchi xavfsizlik auditi (W14)

Sana: 2026-12. Asos: `8a1c881`, branch `w14-security`. Birinchi audit va himoya choralari — `docs/SECURITY.md`,
`infra/SECURITY.md`. Admin moliya/royalti/ops branch'i (`claude/pensive-pasteur-nvbqjl`, `7f06bf5`) audit davomida
birlashtirildi (`b8178e4`) va uning kodi ham ko'rib chiqildi: `apps/api/src/admin/{finance,royalties,ads,campaigns,ops,security,analytics}`,
`apps/api/src/royalty`, `ApprovalService` (`internalOnly`, `create()`), IP allowlist guard.

## Qamrov

Joriy kod qayta ko'rib chiqildi: barcha marshrutlarda authn/authz (IDOR), step-up/MFA, kirish validatsiyasi, mass
assignment, SSRF, storage kalitlari/path traversal, yuklashlar, XSS/CSP, CSRF, open redirect, webhook imzo/IP/replay,
to'lov summasini o'zgartirish va idempotentlik, poyga holatlari, sirlarning sizib chiqishi, rate limit,
JWT/refresh/sessiya bekor qilish, CORS, Next ilovalari xavfsizlik sarlavhalari, worker fayl ishlovi (ffmpeg, zip slip,
dekompressiya bombasi), PII niqoblash, ma'lumot eksporti, `pnpm audit`, Docker/compose, GitHub Actions, deploy sirlari
(`infra/prod/secrets.sh`, sops).

## Topilmalar

| ID | Daraja | Soha | Tavsif | Tuzatish | Test |
| --- | --- | --- | --- | --- | --- |
| SEC2-01 | Yuqori | Authn / 2FA | 2FA yoqilgan foydalanuvchi SMS/parol bilan kirgach (2FA tasdiqlanmagan `mfa=false` token) rolsiz marshrutlarning barchasiga kira olardi: profil, pleylistlar, to'lov usullari, oila a'zolari, ma'lumot eksporti, sessiyalar. MFA faqat admin/studio rollari uchun tekshirilardi. Endi `JwtAuthGuard` bunday tokenni faqat `@AllowMfaPending()` marshrutlarida qabul qiladi (`/auth/mfa/verify`, TOTP sozlash, logout, `GET /me`). Ommaviy marshrutlarda u anonim deb hisoblanadi, qolganlarida `403 MFA_REQUIRED` | `03b9644`, `a930acb` | `apps/api/test/auth.e2e-spec.ts` — "SEC2-01"; `security.e2e-spec.ts` — C1 (step-up ham rad) |
| SEC2-04 | O'rta | Integratsiyalar / SSRF | Admin integratsiyaning ommaviy `url`/`host` maydonini o'z serveriga o'zgartirsa, saqlangan sir (API kalit, parol) keyingi so'rovda o'sha serverga yuborilardi. Bundan tashqari ichki manzillarga (localhost, IP, `.internal`) SSRF mumkin edi. Endi manzil o'zgarsa barcha sozlangan sirlar shu so'rovda qayta kiritilishi yoki tozalanishi shart (`secret_required_on_endpoint_change`). Manzil faqat `https` va ommaviy host bo'lishi kerak: IP, bitta yorliqli nom, localhost va ichki zonalar taqiqlangan. To'rt ko'z tasdig'ida ham tekshiriladi | `3bd4712` | `apps/api/test/integrations.e2e-spec.ts` — "SEC2-04" |
| SEC2-05 | O'rta | Admin authz | `users.block` ruxsati bor xodim eski `/admin/users/:id/block` va `/bans` marshrutlari orqali boshqa xodimni (jumladan super-adminni) bloklashi yoki ban qilishi mumkin edi. Xuddi shu xodim `revoke-sessions` bilan xodim sessiyalarini bekor qila olardi, `users.impersonate` bilan esa xodim nomidan view-as qilish mumkin edi. Endi xodimga qarshi bu amallar uchun `admins.manage` ham talab qilinadi | `c904890` | `apps/api/test/admin-users.e2e-spec.ts` — ban testi |
| SEC2-06 | O'rta | To'lovlar / poyga | Admin qaytarishida (refund) qoldiq tekshiruvi va `pending` yozuvi qulfsiz bajarilardi. Ikki parallel so'rov ikkalasi ham "qoldiq yetarli" deb provayderga ikki marta qaytarish yuborardi, ya'ni ortiqcha pul qaytarilardi. Endi tekshiruv va yozuv to'lov qatori `FOR UPDATE` qulfi ostida, bitta tranzaksiyada | `fa189c6` | `apps/api/test/billing.e2e-spec.ts` — admin refund (2 parallel so'rov → 1 ta provayder chaqiruvi) |
| SEC2-07 | O'rta | Bog'liqliklar | `nodemailer@7` (worker) da bir nechta advisory bor edi: CRLF sarlavha in'eksiyasi, addressparser ReDoS, OAuth2 TLS tekshiruvi. `semver@7.8.5` (bullmq) da range ReDoS bor edi. Yechim: `nodemailer ^11.1.0` va root `pnpm.overrides`da `semver >=7.8.6` | `7d13444` | worker jest (mailer testlari), `pnpm audit` |
| SEC2-08 | O'rta | Admin / IP allowlist | `admin_ip_allowlist_enabled` sozlamasini umumiy `PUT /admin/settings/:key` orqali yoqish mumkin edi. Bunda `security.manage` ruxsati ham, maxsus endpoint'dagi tekshiruvlar ham (`IP_ALLOWLIST_EMPTY`, so'rovchining IP'si — `LOCKOUT_PREVENTED`) chetlab o'tilardi, ya'ni `settings.manage` egasi adminlarni bloklab qo'yishi mumkin edi. Endi bu kalit umumiy PUT'da `400 SETTING_DEDICATED_ENDPOINT` (`details.endpoint`) qaytaradi | `90bb54d` | `apps/api/test/admin-ops.e2e-spec.ts` — IP ro'yxati testi |
| SEC2-L01 | Past | XSS | Ijtimoiy tarmoq havolalari, leybl sayti, ariza havolalari va reklama `clickUrl` maydonlari `javascript:` va `data:` sxemalarini qabul qilardi; `<a href>` da saqlangan XSS xavfi bor edi. Endi `httpUrlSchema` (`packages/shared`) faqat `http(s)` qabul qiladi | `f863a39` | `apps/api/src/common/security/security-audit-2.spec.ts` |
| SEC2-L02 | Past | Webhook | Click: `CLICK_SECRET_KEY` bo'sh, `service_id` esa sozlangan bo'lsa, imzoni har kim hisoblay olardi. Endi bunday holatda imzo rad etiladi (fail-closed) | `605c439` | `security-audit-2.spec.ts` — "SEC2-L02" |
| SEC2-L03 | Past | Maxfiylik / eksport | Ma'lumot eksportini qo'lda yakunlashda `resultAssetId` maxfiy bucket'dagi istalgan fayl bo'lishi mumkin edi, masalan boshqa foydalanuvchining ariza hujjati. Bunda u so'rovchiga berilar, keyin retention tomonidan o'chirilardi. Endi qo'lda berilgan fayl faqat shu xodim yuklagan va hech narsaga biriktirilmagan bo'lishi kerak | `943fb09` | `apps/api/test/admin-users.e2e-spec.ts` — maxfiylik testi |
| SEC2-L04 | Past | XSS | `PUT /admin/app-versions` `storeUrl` maydoni `javascript:` sxemasini qabul qilardi, qiymat esa ommaviy `GET /app-version` orqali mijozlarga uzatiladi. Endi `httpUrlSchema` ishlatiladi | `66efebc` | `security-audit-2.spec.ts` — "SEC2-L04" |
| SEC2-L05 | Past | Royalti to'lovlari | Bank CSV'da rekvizitlar studio'dagidan boshqa AAD kontekstida deshifrlanardi (`id` va `payout_account:<id>`). Natijada haqiqiy hisoblarda CSV'ga hisob raqami tushmasdi. Bundan tashqari, to'lov eksporti balansni tranzaksiyadan tashqarida o'qirdi, shuning uchun parallel ikki eksport bir balansni ikki marta to'lovga chiqarishi mumkin edi. Endi kontekst to'g'ri, balans o'qish va to'lov yaratish esa `pg_advisory_xact_lock` ostida bitta tranzaksiyada | `51e972e` | `apps/api/test/royalty.e2e-spec.ts` — to'lov eksporti (studio konteksti bilan) |

### Tuzatilmagan (past / ma'lumot uchun)

| ID | Daraja | Soha | Tavsif va sabab |
| --- | --- | --- | --- |
| SEC2-N01 | Past | Web UI | SEC2-01 dan keyin web ilovada 2FA yoqilgan foydalanuvchi `403 MFA_REQUIRED` oladi, chunki tinglovchi web'da 2FA kod kiritish oynasi yo'q. Studio/admin'da bunday oyna bor. Web jamoasi uchun alohida vazifa (UI + i18n) |
| SEC2-N02 | Past | Billing | Octo: server-server holat javobida `total_sum` bo'lmasa summa solishtirilmaydi. Holat Octo API'sidan (ishonchli manba) olinadi, summa esa to'lov yaratilganda bizda belgilanadi |
| SEC2-N03 | Past | Promo | `firstTimeOnly` tekshiruvi qulfsiz: bir foydalanuvchi parallel ikki checkout'da ikki marta "birinchi" chegirma olishi mumkin. Umumiy limitlar atomik, ta'sir — bitta oylik chegirma |
| SEC2-N04 | Past | SMS webhook | Vaqt belgisi / replay oynasi yo'q. Imzo bor, ta'siri faqat yetkazish holatiga |
| SEC2-N05 | Past | Worker | ffmpeg/ffprobe uchun `-protocol_whitelist file` qo'shimcha himoya sifatida qo'shilishi mumkin. Kirish fayllari mahalliy, magic-bytes va format tekshiruvidan o'tadi, playlist (HLS/concat) formatlari rad etiladi |
| SEC2-N06 | Past | Next | Middleware matcher prefetch so'rovlarini o'tkazib yuboradi, shuning uchun ularda CSP/sarlavhalar yo'q. Bu JSON/RSC javoblar, HTML emas |
| SEC2-N07 | Past | Auth | Parolni tiklash tokeni URL query'da. `Referrer-Policy: strict-origin-when-cross-origin`, token bir martalik va qisqa muddatli |
| SEC2-N08 | Ma'lumot | Deploy | `infra/.sops.yaml` dagi age kalitlari namuna (NAMUNA). Haqiqiy kalitlar deploydan oldin almashtirilishi shart. `secrets.sh` / `deploy.sh` sirlarni tmpfs'ga (`/run/zornavo`) `umask 077` bilan yozadi — muammo topilmadi |
| SEC2-N09 | Past | Bog'liqliklar | Qolgan `pnpm audit` topilmalari faqat dev/test yoki build vaqtida ishlaydigan paketlarda: `vitest@3` → `tinypool@1` / `@vitest/mocker` (critical/moderate, faqat test runner); `parse5` (jest-expo); `deepmerge-ts`, `effect` (`@prisma/config`, build vaqti); `uuid` (google-auth-library, `buf` parametri ishlatilmaydi); `cron-parser` (bullmq, cron'lar faqat koddan). `zod <4.6.6` advisory'si zod 4 uchun; loyiha zod 3 da va massiv o'lchamlari sxemalarda `max()` bilan cheklangan. vitest 4 va zod 4 ga major yangilanish alohida vazifa |
| SEC2-N10 | Ma'lumot | Royalti to'lovlari | Studio rekvizitlari `pending_verification` holatida yaratiladi, lekin ularni `verified` qiladigan admin oqimi yo'q. To'lov eksporti faqat `verified` rekvizitlarni oladi, shuning uchun hozircha hech kim to'lovga tushmaydi. Bu xavfsizlik nuqtai nazaridan xavfsiz (fail-closed), ammo funksional bo'shliq: tasdiqlash oqimi (to'rt ko'z) alohida vazifa |
| SEC2-N11 | Past | Royalti escrow | `resolveHold` va run tasdig'i (`postRun`) bir vaqtda bajarilsa, run'ning `royalty_hold` yozuvlari release qilinmay qolishi mumkin. Pul yo'qolmaydi, faqat escrow'da qoladi (fail-safe). Qo'lda tuzatish: hold'ni qayta yaratib hal qilish |
| SEC2-N12 | Past | Admin | `PATCH /admin/admins/:id` (`admins.manage`) super adminni ham darhol deaktiv qiladi (oxirgisidan tashqari). Imtiyozni kamaytirish bo'lgani uchun dizayn bo'yicha to'rt ko'zsiz, ammo bu DoS vektori. Super adminni faqat super admin deaktiv qilishi tavsiya etiladi |
| SEC2-N13 | Past | Media / ops | `ad_creative` yuklash qoidasi `roles: ['staff']` — umumiy `/media/uploads` orqali `ads.manage`'siz istalgan xodim yuklay oladi (fayl faqat `ads.manage` bilan kreativga biriktiriladi). Ommaviy `GET /flags` yoqilgan bayroq nomlarini ko'rsatadi |

## Ko'rib chiqilgan, muammo topilmagan

- **API asoslari:** helmet qat'iy CSP, CORS allowlist, global guard tartibi (Throttler → JWT deny-by-default → CSRF → Roles/Permission/MFA/StepUp → Maintenance), JWT `HS256` + iss/aud + `typ`, refresh rotatsiyasi, `tokenVersion` orqali bekor qilish.
- **Authz:** pleylist, kutubxona, yuklab olishlar, bildirishnomalar, billing (to'lovlar, to'lov usullari, oila a'zolari) va studio relizlari egasi bo'yicha tekshiriladi. Admin hamkorlar arizasi hujjatlari, moderatsiya preview va support ilovalarida ruxsat va audit bor.
- **Billing webhooklari:** IP allowlist (prodda fail-closed), Payme Basic, Click md5, Uzum Basic+HMAC, Octo imzo + server-server tekshiruv, `FOR UPDATE`, promo rezervi atomik.
- **Media:** presigned PUT (Content-Type/hajm imzoda), tasodifiy UUID kalitlar + `sanitizeFilename`; worker magic bytes, ffprobe va ClamAV bilan tekshiradi, rasmlarni qayta kodlab EXIF'ni olib tashlaydi.
- **Maxfiylik va loglar:** eksport deny-list bilan sanitizatsiya, audit `redactAuditPayload`, pino `redact`, so'rov tanasi logga yozilmaydi.
- **Monitoring:** `/metrics` va `/health/details` faqat ichki tarmoqdan (proksi sarlavhasi bo'lsa 404), prodda `METRICS_TOKEN` majburiy.
- **Next ilovalari:** web — nonce + `strict-dynamic` CSP, xavfsiz redirect; studio/admin — `panel-ui` `buildCsp` + `securityHeaders`.
- **Infra:** prod compose `x-hardened` (no-new-privileges, cap_drop ALL, read-only), Docker socket faqat `socket-proxy` orqali (POST=0). DB portlari faqat xususiy IP'da, dev portlari `127.0.0.1` da.
- **Admin ops (birlashtirilgan):** royalti hisobi (largest remainder, summa ≤ hovuz, split qoplanishi tekshiriladi, `inputsHash` bilan RUN_STALE), tasdiq va to'lov eksporti to'rt ko'z (`internalOnly`), ledger idempotentligi (unikal indekslar, `updateMany(where status)`). Payout va audit CSV formula injection'dan himoyalangan (`csvCell`). `POST /admin/payments/:id/refund` `BillingRefundService` ga delegatsiya qiladi (SEC2-06 qulfi shu yo'lni ham qoplaydi). Rol/admin o'zgarishlari to'rt ko'z va o'ziga nisbatan taqiq bilan. IP guard `clientIp` va break-glass bilan ishlaydi.
- **GitHub Actions:** barcha action'lar SHA bilan pin qilingan, workflow darajasida `permissions: contents: read`, `persist-credentials: false`. Input'lar `env:` orqali uzatiladi (skript in'eksiyasi yo'q), production environment faqat `main`dan.

## Tekshiruv

`pnpm turbo run build typecheck lint test --env-mode=loose --concurrency=2 --continue` (`TEST_DATABASE_URL`, `TEST_REDIS_URL` bilan) —
31/31 vazifa muvaffaqiyatli. API: jest 346/346, e2e 212/212. Worker jest: 89/89. Web 84, studio 27, admin 28, panel-ui 56 — barchasi o'tdi.
