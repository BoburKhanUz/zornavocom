# SMS — provayderlar, OnlineGroup gateway, yetkazish holatlari

> Manba: OnlineGroup SMS gateway'ning rasmiy API hujjati (`https://sms.onlinegroup.uz/api-docs`, PDF nusxasini
> loyiha egasi taqdim etgan, 2026-12-22). Quyida — Zornavo uchun muhim protokol qoidalari va bizning qarorlar.
> Interaktiv OpenAPI: `https://sms.onlinegroup.uz/docs`.

Kod: `apps/api/src/sms/` (`SmsService`, provayderlar, webhook, segment hisoblash).

## 1. Umumiy arxitektura

- `SmsService.send(phone, text, opts)` provayderlarni tartib bo'yicha sinaydi: `settings.sms_providers_order`
  (bo'sh bo'lsa env `SMS_PROVIDERS`), masalan `eskiz,playmobile,onlinegroup`. Har urinish `sms_logs` ga yoziladi
  (provayder, urinish raqami, maskalangan matn, provayder xabar ID, segmentlar, holat).
- Kunlik budjet: `sms_daily_budget` (0 — umuman yuborilmaydi).
- Failover qoidalari (xato turi `SmsProviderError.errorClass`):

| Javob | Turi | Nima bo'ladi |
|---|---|---|
| 429, 5xx, tarmoq xatosi, timeout | `retryable` | Keyingi provayderga o'tiladi |
| 401 / 403 (kalit noto'g'ri, o'chirilgan, scope yo'q) | `permanent` | ALERT logi + keyingi provayder |
| 422 `loc` ichida `phone` (O'zbekiston raqami emas) | `invalid_recipient` | Failover **to'xtaydi** → `400 SMS_INVALID_PHONE` (boshqa provayder ham yubora olmaydi) |
| 422 boshqa maydon (matn, ttl) | `permanent` | Keyingi provayder |

- 429 da provayder ichida kutish (3 s → 10 s → 30 s, bir xil `Idempotency-Key` bilan) faqat fon xabarlari uchun
  (`allowBackoff`, standart: OTP bo'lmagan xabarlar). OTP'da foydalanuvchi kutib turibdi — darhol keyingi provayder.

## 2. OnlineGroup gateway protokoli (hujjatdan)

Gateway — Android telefonlardagi haqiqiy SIM kartalar orqali SMS yuboruvchi HTTP API. Navbat, SIM tanlash,
qayta urinish, kvota gateway ichida.

### Autentifikatsiya
- Har so'rovda **faqat** `X-API-Key: sk_...` sarlavhasi. `Authorization: Bearer`, query yoki cookie qabul qilinmaydi.
- Kalit "Ilovalar" sahifasida ilova yaratilganda **bir marta** ko'rsatiladi (bazada faqat HMAC xeshi). Yo'qolsa —
  yangi ilova yaratiladi. Har tizim uchun alohida ilova/kalit.
- Scope'lar mustaqil: `sms:send` (`/v1/sms*`), `otp:send` (`/v1/otp/*`); yo'q bo'lsa 403.
- Bizda: `ONLINEGROUP_API_KEY` (env), hech qachon logga yozilmaydi; xato xabarlarida ham yo'q.

### Endpointlar (bazaviy manzil `https://sms.onlinegroup.uz`, barcha tanalar `application/json`)

| Endpoint | Vazifa | Ruxsat |
|---|---|---|
| `POST /v1/otp/request` | Gateway OTP kodini yuborish | `otp:send` |
| `POST /v1/otp/verify` | Gateway OTP kodini tekshirish | `otp:send` |
| `POST /v1/sms` | Oddiy SMS | `sms:send` |
| `GET /v1/sms/{id}` | Bitta xabar holati (boshqa ilovaniki → 404) | `sms:send` |
| `GET /v1/sms?limit&offset` | Ro'yxat (limit ≤ 200, yangisidan eskisiga) | `sms:send` |
| `GET /health` | Tiriklik (kalitsiz) | — |

### Telefon raqami
Istalgan ko'rinish qabul qilinadi va E.164 ga keltiriladi: `901234567`, `90 123 45 67`, `+998 (90) 123-45-67`,
`998901234567`, `8998901234567` → `+998901234567`. Boshqasi — `422` ("O'zbekiston raqami emas"), xorijiy raqamlar
qabul qilinmaydi. 422 qayta urinib ko'riladigan xato emas. Biz `+998...` (E.164) yuboramiz.

### `POST /v1/sms`
| Maydon | Turi | Izoh |
|---|---|---|
| `phone` | string, majburiy | istalgan ko'rinishda |
| `text` | string, 1–1000 | uzun matn segmentlarga bo'linadi, har biri pul turadi |
| `kind` | `transactional` \| `marketing` | standart `transactional` |
| `ttl_seconds` | int, 10–86400 | berilmasa navbatda cheksiz turadi |

Ustuvorlik: `otp` (10, faqat OTP endpointi) → `transactional` (50) → `marketing` (90, faqat 09:00–20:59 Toshkent;
tunda `queued` holatda ertalabgacha kutadi, TTL tugasa `expired`).

Javob `201` (takroriy `Idempotency-Key` → `200`, o'sha xabar):
```json
{ "id": "9c1e4d77-…", "phone": "+998901234567", "kind": "transactional", "status": "queued",
  "provider": "device", "segments": 2, "attempts": 0, "error_code": null,
  "queued_at": "2026-08-06T18:20:41Z", "sent_at": null, "delivered_at": null }
```
Matn qaytarilmaydi; `segments` navbatga qo'yilganda bir marta hisoblanadi (operator shuncha SMS deb pul yechadi).
**201 — xabar hozir ketdi degani emas**: SIM kvotasi tugagan bo'lsa `queued` da kutadi.

### Idempotency
- `Idempotency-Key` sarlavhasi (≤ 120 belgi), ilova doirasida yagona, bazada unique constraint — parallel so'rovlar
  ham xavfsiz, kalit **abadiy** eslab qolinadi.
- Kalit — biznes hodisasining **barqaror** ID'si (tasodifiy UUID/vaqt emas).
- Bizda: OTP uchun `otp-<otpCodeId>-onlinegroup`; boshqa xabarlar uchun `SendSmsOptions.idempotencyKey` +
  `-<provayder>`. 120 dan uzun yoki g'alati belgili kalit `h-<sha256>` ga aylantiriladi.
- **`/v1/otp/request` ga Idempotency-Key YUBORILMAYDI**: takroriy kalitda gateway yangi kod yaratadi, lekin SMS
  yubormaydi → foydalanuvchi kiritgan har qanday kod `invalid_code`.

### Xabar holatlari
`queued` → `claimed` (SIM tanlandi) → `dispatched` (telefon qabul qildi) → `sent` (operatorga topshirildi) →
`delivered` (**yakuniy**, delivery report). `failed` (**yakuniy**, sababi `error_code`), `expired` (**yakuniy**,
`ttl_seconds` tugadi). `claimed`/`dispatched` da 30 s dan ko'p qolsa `queued` ga qaytadi (boshqa SIM); uch urinishda
javob bo'lmasa `failed/NO_ACK`. Ya'ni `sent` keyin `queued` bo'lishi mumkin — faqat uchta yakuniy holat qaytmaydi.

Bizning `sms_logs.status` ga moslash: `queued/claimed/dispatched/sent` → `sent`; `delivered` → `delivered`;
`failed/expired` → `failed` (`error_message = "<holat>: <error_code>"`). Holat faqat oldinga siljiydi.

### Webhook va imzo
- Ilovada `webhook_url` berilsa, har holat o'zgarishida POST keladi; `webhook_secret` ham bir marta ko'rsatiladi.
- Bizning manzil: **`https://api.zornavo.com/webhooks/sms/onlinegroup`**.
- Tana: `{ event: "message.status", message_id, phone, kind, status, provider, error_code, sent_at, delivered_at }`.
- `X-Signature = HMAC-SHA256(XOM tana, webhook_secret)`, kichik harfli hex; prefiks/versiya/vaqt tamg'asi yo'q.
  **Xom baytlar** imzolanadi — JSON'ni parse qilib qayta serializatsiya qilsangiz bayt (probel, kalit tartibi) va
  imzo o'zgaradi. Solishtirish — `timingSafeEqual`.
- Imzo tekshirilmasa — har kim soxta `delivered` yubora oladi.
- Qayta urinishlar: javob 2xx bo'lmasa yoki ulanish uzilsa 1, 5, 25 s dan keyin (jami 4 urinish), har biri 10 s
  timeout. Shuning uchun endpoint tez javob beradi va ishlov takrorga chidamli (`message_id + status`).

Bizdagi amalga oshirish (`sms-webhook.controller.ts`, `sms-delivery.service.ts`):
- Ochiq marshrut (`@Public`, CSRF yo'q), throttling 1200/daqiqa, tana ≤ 16 KB (kattasi → 413, o'qilmaydi).
- Xom tana faqat shu yo'l uchun `preParsing` hook'da buferlanadi (boshqa marshrutlarga ta'sir qilmaydi).
- Ixtiyoriy IP allowlist: `ONLINEGROUP_WEBHOOK_IPS` (vergul bilan; `TRUST_PROXY` ortida haqiqiy klient IP).
- Javoblar: `200 {ok, result: applied|duplicate|stale|ignored}`; `401 INVALID_SIGNATURE`; `403 WEBHOOK_IP_FORBIDDEN`;
  `400 VALIDATION_ERROR`; `503 WEBHOOK_NOT_CONFIGURED` (secret yo'q);
  `404 SMS_MESSAGE_NOT_FOUND` — `message_id` hali bazada yo'q (yuborish javobi saqlanishidan oldin webhook kelgan
  poyga) — gateway 1/5/25 s da qayta uradi va keyingi urinishda qo'llanadi.
- Idempotentlik: Redis `sms:dlr:onlinegroup:<message_id>:<status>` (7 kun) + shartli `updateMany`.
- Replay himoyasi (SEC2-N04, `webhook-replay.ts`): gateway vaqt tamg'asi yuborsa (`X-Timestamp` /
  `X-Webhook-Timestamp` sarlavhasi yoki tanadagi `timestamp`; unix s/ms yoki ISO) va u ±5 daqiqadan tashqarida
  bo'lsa → `401 WEBHOOK_TIMESTAMP_INVALID`. Hozirgi protokolda tamg'a yo'q — tekshiruv o'tkazib yuboriladi.
  Qayta ishlangan hodisa Redis'da `sms:wh:onlinegroup:id:<sha256(event id)>` (`X-Event-Id` / `X-Webhook-Id` /
  `event_id`) yoki `sms:wh:onlinegroup:sig:<sha256(X-Signature)>` sifatida 7 kun saqlanadi → takror `duplicate`.
  `404 SMS_MESSAGE_NOT_FOUND` belgilanmaydi (gateway qayta urinishi qo'llanishi kerak).
- Webhook kelmay qolsa: `SmsDeliveryService.reconcileOnlineGroup({ limit })` — `GET /v1/sms/{id}` bilan solishtirish
  (worker/cron chaqirishi uchun; limit kichik, chunki 60 so'rov/daqiqa yuborish bilan umumiy).

### Xato kodlari (`error_code`)
Telefondan: `GENERIC_FAILURE` (operator rad etdi, ko'pincha antispam — matnni tekshiring; gateway boshqa SIM'ga
o'tadi), `NO_SERVICE` (tarmoq yo'q; boshqa SIM), `RADIO_OFF`, `LIMIT_EXCEEDED` (Android chastota chegarasi),
`NULL_PDU` (matn muammosi), `NOT_DELIVERED` (raqam o'chiq/bloklangan; qayta urinish foydasiz), `SEND_THREW`,
`ERROR_<raqam>`. `GENERIC_FAILURE`/`NO_SERVICE` dan keyin xabar hali yetib borishi mumkin — yakuniy so'z `status`da.

Gateway: `TTL_EXPIRED`, `NO_ACK` (xabar yuborilgan bo'lishi ham mumkin), `DEVICE_UNREACHABLE` (o'zi qayta navbatga
qo'yadi), `BLOCKED_NOT_ALLOWED` — raqam gateway'ning `SMS_ALLOWED_RECIPIENTS` ro'yxatida yo'q (dev/staging himoyasi;
xabar navbatga tushadi, lekin uzatilmaydi). **Productionda bu kod ALERT logi beradi** (`alert: sms_blocked_not_allowed`).

Zaxira provayder (telefonlar band bo'lsa OTP tijorat provayder orqali): `PROVIDER_NOT_CONFIGURED`, `HTTP_<kod>`,
`NETWORK_ERROR`, `UNKNOWN` — server sozlamasi, ilova tomonidan hal qilinmaydi.

Metrikalar (`/metrics`): `zornavo_sms_delivery_events_total{provider,status,error_code}` (delivery rate =
delivered / (delivered + failed)), `zornavo_sms_segments_total{provider,encoding}`,
`zornavo_sms_webhook_rejected_total{provider,reason}`, `zornavo_sms_attempts_total{provider,status}`.
`error_code` label'i normallashtiriladi (`ERROR_N`, `HTTP_N`, `OTHER`).

### Limitlar va 429
| Limit | Nima bo'yicha | Standart |
|---|---|---|
| So'rovlar | API kalit, daqiqada (holat so'rash ham sanaladi) | 60/daqiqa |
| OTP bitta raqamga | raqam, **barcha ilovalar uchun umumiy**, sirg'aluvchi soat | 5/soat |
| OTP qayta yuborish | ilova + raqam | 60 s |
| SIM kvotasi | segment bo'yicha (soatlik, kunlik, oylik) | oyiga 600 segment |

429 tanasi `{ "detail": "..." }` (o'zbekcha), **`Retry-After` qaytarilmaydi**; rad etilgan so'rov ham hisobga
tushadi — darhol qayta urinmang: 3 s, 10 s, 30 s. 429 ni foydalanuvchiga "xato" deb ko'rsatmang.

### Matn uzunligi va narx
| Kodlash | Qachon | 1 segment | Bo'lingan |
|---|---|---|---|
| GSM-7 | hamma belgi GSM alifbosida (lotin, raqam, oddiy tinish) | 160 | 153 |
| UCS-2 | bittagina "begona" belgi | 70 | 67 |

`^ { } [ ] ~ \ | €` GSM-7 da 2 slot; emoji UCS-2 da 2 slot. **O'zbek tipografik apostroflari** `ʻ` (U+02BB),
`ʼ` (U+02BC), `‘` (U+2018), `’` (U+2019) va **har qanday kirill harfi** butun xabarni UCS-2 ga o'tkazadi
(150 belgili matn: `'` bilan 1 segment, `ʻ` bilan 3 — narx 3×). Faqat ASCII `'` (U+0027) ishlating; OTP matnini
qisqa tuting (`Tasdiqlash kodi: 482913` — 23 belgi).

## 3. Zornavo qarorlari

1. **OTP — o'zimizniki.** Kodni `OtpService` yaratadi, xeshlaydi va tekshiradi (cheklovlar, bloklash, Turnstile,
   multi-provayder failover — `apps/api/src/auth/otp.service.ts`). OnlineGroup OTP uchun faqat **transport**:
   `POST /v1/sms`, `kind=transactional`, `ttl_seconds = min(OTP TTL, 120)` (kech kelgan kod foydasiz),
   `Idempotency-Key = otp-<otpCodeId>-onlinegroup` (qayta urinish ikkinchi SMS yubormaydi).
2. **Gateway OTP (`/v1/otp/*`) ulanmagan.** Mijoz metodlari bor (`requestGatewayOtp`, `verifyGatewayOtp` —
   `verified === true` qat'iy tekshiruvi, Idempotency-Key'siz), testlangan, lekin `OtpService` ga ulanmagan va
   `ONLINEGROUP_USE_GATEWAY_OTP` env qo'shilmagan. Sabablar: (a) gateway kodni o'zi yaratadi — Eskiz/Playmobile'ga
   failover qilganda boshqa kod ketadi, ikki manbali tekshiruv murakkab va xavfli; (b) bizning cheklovlar
   (telefon/IP/qurilma, eksponensial bloklash, step-up, `otp_codes` audit) gateway'ning 3 urinish / 60 s / 5 soat
   qoidalaridan qat'iyroq va sozlanadigan; (c) 5/soat limiti **barcha ilovalar uchun umumiy** — boshqa tizim
   limitni yeb qo'ysa bizning foydalanuvchi kod ololmaydi. Kelajakda kerak bo'lsa: `request_id` faqat serverda
   (`otp_codes` qatorida) saqlanadi, klientga hech qachon berilmaydi.
3. **Matn siyosati** — sozlama `sms_text_policy` (`settings` jadvali, standart
   `{ normalizeApostrophes: true, forceLatinOtp: true }`):
   - `normalizeApostrophes` — barcha chiquvchi SMS'larda `ʻ ʼ ‘ ’` (hamda `` ` `` va `´`) → `'`.
   - `forceLatinOtp` — OTP `uz-Cyrl` va `ru` lokallarda ham lotincha ASCII (`SmsService.sendOtp`, `otpSmsText`).
     Kirill OTP matni ham < 70 belgi (1 segment), lekin lotin varianti SIM kvotasini va antispam xavfini kamaytiradi.
   - OTP shablonlari 4 tilda (`apps/api/src/sms/sms-text.ts`), barchasi ≤ 70 belgi, lotin variantlari GSM-7.
4. **Provayder health**: `SmsService.providerHealth()` → `[{ provider, configured, ok, latencyMs, detail, active }]`
   (OnlineGroup — kalitsiz `GET /health`). Admin ops health UI shu metoddan foydalanadi.

## 4. Muhit o'zgaruvchilari

| O'zgaruvchi | Izoh |
|---|---|
| `ONLINEGROUP_BASE_URL` | standart `https://sms.onlinegroup.uz` |
| `ONLINEGROUP_API_KEY` | `sk_...`; bo'sh bo'lsa provayder o'chiq |
| `ONLINEGROUP_WEBHOOK_SECRET` | webhook imzosi; bo'sh bo'lsa webhook 503 |
| `ONLINEGROUP_WEBHOOK_IPS` | ixtiyoriy IP allowlist (vergul bilan) |

Productionda `SMS_PROVIDERS` ichida `onlinegroup` bo'lsa `ONLINEGROUP_API_KEY` (`sk_` bilan) va
`ONLINEGROUP_WEBHOOK_SECRET` (≥ 16 belgi, namuna qiymat emas) majburiy — aks holda API ishga tushmaydi.
Eski `ONLINEGROUP_API_URL`, `ONLINEGROUP_SEND_PATH`, `ONLINEGROUP_TOKEN`, `ONLINEGROUP_FROM` olib tashlandi.

## 5. Ishga tushirish tekshiruv ro'yxati
1. OnlineGroup panelida Zornavo uchun alohida ilova (scope: `sms:send`), `webhook_url` =
   `https://api.zornavo.com/webhooks/sms/onlinegroup`; kalit va secret'ni prod `.env` ga yozing.
2. `SMS_PROVIDERS` / `sms_providers_order` da `onlinegroup` o'rnini belgilang.
3. Staging'da `BLOCKED_NOT_ALLOWED` chiqsa — gateway'ning `SMS_ALLOWED_RECIPIENTS` ro'yxatiga test raqamini qo'shing.
4. `/metrics` da `zornavo_sms_delivery_events_total` o'sayotganini va `zornavo_sms_webhook_rejected_total` nolga
   yaqinligini tekshiring.
