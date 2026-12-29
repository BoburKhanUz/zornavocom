# Erta tinglash (presale) — V1

Artist relizni ommaviy premyeradan oldin platformaga qo'yadi va narx belgilaydi. Muxlislar artist ulashgan havola
(`zornavo.com/presale/<id>`) orqali sotib oladi va premyeragacha tinglaydi. Bozor tadqiqoti:
[research/PRESALE.md](research/PRESALE.md). Mahsulot qarorlari §5 dan olingan; farq qilgan joyda shu hujjat va kod ustun
(masalan, mobil do'kon kanallari qo'shilgan).

> Standart holatda funksiya **o'chiq** (`presale_enabled = false`). U pilot artistlar bilan admin panel → Erta tinglash →
> Sozlamalar orqali yoqiladi.

## 1. Qanday ishlaydi

```
Artist (Studio) ─ yaratish/tahrir ─► draft ─ yuborish ─► pending_review ─┬─ admin rad etadi ─► rejected (tahrir → qayta yuborish)
  │ huquq kafolati majburiy                     (leybl artisti bo'lsa:  └─ admin tasdiqlaydi ─► approved
  │ narx, ko'proq to'lash, startsAt, premiereAt   avval leybl tasdig'i)                │ startsAt keldi (worker sweep)
  ▼                                                                                   ▼
Muxlis ── havola ──► presale sahifasi ── 30 s preview (alohida shifrlangan HLS) ──► live ── premiereAt ──► ended (hamma uchun ochiq)
            │ sotib olish (kanal platformaga qarab) ─► xarid `paid` + qo'llab-quvvatlovchi raqami (#N)
            └─ xaridor premyeragacha to'liq relizni tinglaydi (shifrlangan HLS, kalit tokeni bilan)
Bekor qilish (artist/admin) yoki premyera > `presale_auto_refund_delay_days` kechiksa ─► cancelled + avtomatik qaytarish
```

**Holatlar:** `draft`, `pending_review`, `approved`, `rejected`, `live`, `ended`, `cancelled`.

**Ma'lumotlar modeli** (`apps/api/prisma/schema.prisma`, migratsiya `*_presale`):

| Jadval | Mazmuni |
| --- | --- |
| `presales` | Har bir reliz uchun bittasi: narx (so'm), ko'proq to'lashga ruxsat, `startsAt`, `premiereAt`, holat, huquq kafolati (vaqt + kim), leybl tasdig'i, preview asset. |
| `presale_purchases` | Foydalanuvchi bilan presale juftligi uchun bitta to'langan xarid (qisman unique indeks). Unda `supporter_number` (ketma-ket, faqat `paid` holatda), provayder, do'kon tranzaksiya ID'si, qaytarish holati bo'ladi. |
| `presale_ledger` | Alohida daftar: `sale`, `commission`, `store_fee`, `refund*`, `payout`. Bu pul **pro-rata royalti fondiga kirmaydi**. Artistga to'lov kanal hold'i tugagach amalga oshadi (`available_at`; quyida "Payout hold: kanal bo'yicha"). |
| `presale_reminders` | "Eslatish" obunalari (−24 soat va −1 soat bildirishnomalari). |

**Anti-fraud:**
- Bir foydalanuvchi bitta presale'ni bir marta to'laydi.
- Artist yoki uning jamoasi o'z relizini sotib ololmaydi (`PRESALE_SELF_PURCHASE`).
- Checkout urinishlariga foydalanuvchi va qurilma bo'yicha soatlik limit bor (`presale_velocity_*`).
- Do'kon xaridi foydalanuvchiga bog'langan: iOS'da `appAccountToken = userId`, Android'da `obfuscatedAccountId = sha256("zornavo:"+userId)`. Server ikkalasini ham tekshiradi.
- Bitta do'kon tokeni qayta yuborilsa, yangi xarid yaratilmaydi (replay).

**Bildirishnomalar** (worker, `presale` navbati):
- har 5 daqiqada `sweep`: holat o'tishlari, eslatmalar (−24 soat, −1 soat) va avtomatik qaytarish;
- har kuni `digest`: artistga sotuvlar dayjesti.

### Kim nimani ko'radi

| Kim | Premyeragacha | Premyeradan keyin |
| --- | --- | --- |
| Mehmon / sotib olmagan | Sahifa, narx, 30 s preview (alohida rendition) | Odatdagi reliz |
| Xaridor | To'liq reliz (shifrlangan HLS, kalit tokeni, qurilma limiti) | Odatdagi reliz |
| Premium | Relizda artist Premium erta kirish oynasini (`earlyAccessAt`) belgilagan bo'lsa, shu vaqtdan erta kiradi. Aks holda sotib oladi (`presale_premium_discount_percent` chegirmasi bilan) | Odatdagi reliz |
| Artist / jamoa, moderator (2FA) | To'liq (tekshirish uchun) | — |

> `all_free_mode = true` (ishga tushish rejimi) hammani Premium qiladi. Relizda `earlyAccessAt` ham belgilangan bo'lsa,
> presale amalda bepul bo'lib qoladi. Pilotda `all_free_mode` ni o'chiring yoki presale relizlarida erta kirish oynasini qo'ymang.

## 2. Sozlamalar (`settings` jadvali, admin → Erta tinglash → Sozlamalar)

### Payout hold: kanal bo'yicha

**Qoida: artistga faqat platforma pulni haqiqatan olgandan keyin to'lanadi.** Har ledger yozuvining `available_at` i
(`PresaleLedgerService.recordSale`) = `paid_at + kanal hold'i`, kanal xaridning provayderidan aniqlanadi:

| Kanal | Provayder | Sozlama (standart) | Nega |
| --- | --- | --- | --- |
| `local` | Click, Payme, Uzum, Octo, karta | `presale_payout_hold_days` (14) | Pul platformaga darhol keladi; hold — chargeback/qaytarish oynasi |
| `apple` | `app_store` | `presale_payout_hold_days_apple` (76) | Apple sotuvni Apple fiskal oyi tugagach ~45 kun ichida to'laydi; oy boshidagi sotuv uchun eng yomon holat ~76 kun |
| `google` | `google_play` | `presale_payout_hold_days_google` (46) | Google sotuv oyidan keyingi oyning ~15-sanasida to'laydi; eng yomon holat ~46 kun |

- Qaytarish bekor qilinsa (Apple `REFUND_REVERSED` yoki admin tiklashi) qayta kredit
  `max(sotuvning available_at, hozir + xarid kanalining hold'i)` gacha ushlanadi: do'kon tiklangan pulni keyingi
  to'lovlaridan birida qayta qo'shadi.
- Ikkala do'kon sozlamasi pul bilan bog'liq — `FOUR_EYES_SETTING_KEYS` (o'zgartirish boshqa admin tasdig'idan keyin).
  Sozlama o'zgarishi faqat yangi yozuvlarga ta'sir qiladi; mavjud `available_at` qayta hisoblanmaydi.
- Studio sotuvlar panelida "Keyingi ochilish" sanasi shu `available_at` dan olinadi (`PresaleLedgerService.totals`),
  dashboard `payout.holdDays` / `holdDaysApple` / `holdDaysGoogle` ni qaytaradi va panel do'kon sotuvlari kechroq
  ochilishini izohlaydi. Presale payout (artistga to'lash) ulanganda u ham faqat `available_at <= hozir` yozuvlarni to'laydi.
- Mavjud ma'lumotlar: ishga tushirishdan oldin prod'da do'kon sotuvlari yo'q, shuning uchun migratsiya kerak emas
  (14 kunlik `available_at` bilan yozilgan do'kon yozuvlari bo'lsa, ularni qayta hisoblash kerak bo'lardi).
- **Keyingi yaxshilash:** Apple (Sales and Trends / Payments and Financial Reports) va Google Play (Earnings report)
  moliyaviy hisobotlari bilan solishtirish (reconciliation) — har sotuvni do'kon pulni haqiqatan o'tkazgan kuni ochish;
  shunda belgilangan "eng yomon holat" hold'i o'rniga aniq sana ishlatiladi.

| Kalit | Standart | Izoh |
| --- | --- | --- |
| `presale_enabled` | `false` | Butun funksiya |
| `presale_price_min` / `_max` / `_default` | 5000 / 50000 / 10000 | So'm |
| `presale_commission_percent` | 15 | Platforma komissiyasi (to'lov tizimi haqi alohida) |
| `presale_window_min_days` / `_max_days` | 1 / 30 | Sotuv oynasi (`startsAt` → `premiereAt`) |
| `presale_payout_hold_days` | 14 | Mahalliy provayderlar (Click/Payme/Uzum/Octo): chargeback/qaytarish oynasi |
| `presale_payout_hold_days_apple` | 76 | App Store sotuvlari: Apple platformaga to'lagunicha (0–180, to'rt ko'z) |
| `presale_payout_hold_days_google` | 46 | Google Play sotuvlari: Google platformaga to'lagunicha (0–180, to'rt ko'z) |
| `presale_preview_seconds` | 30 | Worker shu uzunlikda alohida shifrlangan preview yaratadi |
| `presale_premium_discount_percent` | 0 | Premium chegirmasi |
| `presale_pay_more_max_multiplier` | 10 | "Ko'proq to'lash" yuqori chegarasi (narx × N) |
| `presale_channel_ios` | `apple_iap` | `apple_iap` \| `local` \| `web_only` |
| `presale_channel_android_play` | `google_play` | `google_play` \| `local` \| `web_only` |
| `presale_channel_android_apk` | `local` | `local` \| `web_only` |
| `presale_store_fee_percent` | 30 | Do'kon komissiyasi taxmini, ledger'da `store_fee` |
| `presale_auto_refund_delay_days` | 7 | Premyera kechikishi chegarasi |
| `presale_velocity_per_hour` / `_per_device_per_hour` | 5 / 10 | Checkout urinishlari |
| `presale_store_products` | `{ios:[],android:[]}` | Do'kon narx pog'onalari: `{productId, priceUzs}`. Admin formasida yo'q — `PUT /admin/settings/presale_store_products` orqali (JSON) |
| `presale_fiscal` | — | Fiskal chek pozitsiyasi (IKPU, nom). Admin formasida yo'q, JSON orqali |
| `stream_key_token_mode` | `presale` | `presale` — faqat premyeradan oldingi presale treklari; `all` — barcha treklar. Bu saytga tegishli: mobil ilova tokenni har bir trekda oladi (native pleyer kalitni boshqa yo'l bilan ola olmaydi) |
| `stream_key_token_ttl_sec` | 300 | Kalit tokeni muddati |
| `stream_key_rate_per_minute` | 30 | Foydalanuvchi × trek bo'yicha kalit so'rovlari |
| `stream_presale_url_ttl_sec` | 120 | Presale playlist/segment imzosi muddati |
| `stream_presale_max_devices` | 2 | Bir vaqtda tinglash mumkin bo'lgan qurilmalar |
| `stream_key_anomaly_threshold` | 5 | Sutkadagi qurilma/IP soni → `fraud_flags` (admin "Firibgarlik") |

Maxfiy qiymatlar faqat muhit o'zgaruvchilarida saqlanadi (`.env.example`, `infra/prod/.env.prod.example`):
- `STREAM_KEY_TOKEN_SECRET`
- `APPLE_IAP_*` (bundle ID, issuer/key ID, `.p8` kalit, Apple Root CA G3)
- `GOOGLE_PLAY_*` (paket nomi, service account JSON)
- `PRESALE_*_RETURN_URL`

Bular kodga yozilmagan. Testlarda HTTP va kalitlar mock qilinadi.

## 3. Sotib olish kanallari

| Platforma | Kanal | Oqim |
| --- | --- | --- |
| Web | har doim `local` | Click / Payme / Uzum / karta → provayder sahifasi → `/presale/return` (holat so'raladi) → fiskal chek |
| iOS | `presale_channel_ios` | `apple_iap`: StoreKit 2 (consumable narx pog'onasi), `jwsRepresentation` → `POST /presales/:id/store/apple`; server x5c zanjirini Apple Root CA bilan tekshiradi |
| Android (Google Play build) | `presale_channel_android_play` | `google_play`: Play Billing → `POST /presales/:id/store/google`; server Play Developer API orqali tekshiradi va `acknowledge` qiladi |
| Android (APK) | `presale_channel_android_apk` | `local`: ilova ichidagi brauzer (`expo-web-browser`) → `zornavo://presale/return` → holat so'raladi |
| Istalgan mobil | `web_only` | Faqat "Hisobingizda ochiladi" matni ko'rsatiladi. Havola ham, narx ham yo'q |

**Mobil ilova tafsilotlari:**
- Android tarqatish turi build vaqtida tanlanadi: `ANDROID_DISTRIBUTION=play|apk`. EAS `preview` profili `apk`, `production` esa `play`.
- Do'kon kutubxonasi: **expo-iap 6.8.0** (config plugin `app.config.ts` da). U Expo Go'da ishlamaydi, dev client yoki EAS build kerak.
- Tranzaksiya faqat server `paid` deb tasdiqlagandan keyin yakunlanadi (`finishTransaction`, consumable). Ilova xarid paytida yopilsa, yakunlanmagan xarid keyingi safar qayta yuboriladi.
- **Do'kon tekshiruvchisini aniqlaydigan mantiq yo'q.** Ilovaning xatti-harakati faqat sozlama va build turiga bog'liq. Review vaqtida yashirin xatti-harakat bo'lmaydi.

**Do'kon qoidalari bo'yicha eslatmalar** (yuridik tasdiq talab etiladi):
- Apple raqamli kontentni ilova ichida faqat IAP orqali sotishga ruxsat beradi. Tashqi to'lovga havola yoki "saytda arzonroq" yozuvi faqat ayrim mintaqalardagi entitlement bilan mumkin. Shu sababli iOS uchun `local` kanalini yoqishdan oldin App Review Guidelines 3.1.1 / 3.1.3 ni yuristga tekshirtiring. Standart qiymat `apple_iap`.
- Google Play raqamli kontent uchun Play Billing'ni talab qiladi. Alternativ billing faqat ro'yxatdan o'tgan mamlakatlar va dasturlarda mumkin. APK (Play'dan tashqari) tarqatishda bu talab yo'q.
- `web_only` ikkala do'kon uchun ham xavfsiz variant: ilovada narx ham, havola ham yo'q, xarid saytda qilinadi.
- Do'kon narx pog'onasi presale narxiga teng yoki undan katta eng arzon `presale_store_products` elementi bo'ladi. Pog'onalar App Store Connect / Play Console'da oldindan yaratiladi.

### Do'kon qaytarishlari (avtomatik)

Apple yoki Google xaridni qaytarsa (foydalanuvchi so'rovi, chargeback, firibgarlik), server buni o'zi qayd etadi:
xarid `refunded` (kirish darhol yopiladi — kirish faqat `status = paid`), to'lov `refunded`, ledger teskari yozuvlari
(`refund`, `refund_commission`, `refund_store_fee`), foydalanuvchiga bildirishnoma, audit (`presale.store_refund`),
xom hodisa `payment_events` da. Hamma yo'l idempotent: Apple/Pub/Sub qayta yuborsa yoki RTDN va polling ikkalasi
ushlasa — bitta qaytarish. Admin avval "qaytarish" bosgan (`manual_required`) xarid shu yo'l bilan yakunlanadi.

| Manba | Endpoint / vazifa | Tekshiruv | Sozlash |
| --- | --- | --- | --- |
| App Store Server Notifications V2 (`REFUND`, `REVOKE`, `REFUND_REVERSED`) | `POST /presales/store/apple/notifications` (`{ signedPayload }`) | Butun bildirishnoma va ichidagi `signedTransactionInfo` — ES256 JWS, `x5c` zanjiri `APPLE_IAP_ROOT_CA` (Apple Root CA - G3) gacha, Apple OID'lari, `bundleId`, sandbox ruxsati | App Store Connect → App → App Information → App Store Server Notifications: **Version 2**, Production va Sandbox URL — `https://api.zornavo.com/presales/store/apple/notifications`. Qo'shimcha kalit kerak emas |
| Google Play RTDN (`voidedPurchaseNotification`) | `POST /presales/store/google/rtdn` (Pub/Sub push) | `Authorization: Bearer` — Google OIDC ID token (RS256, Google JWKS), `iss`, `aud = GOOGLE_PLAY_RTDN_AUDIENCE`, `email = GOOGLE_PLAY_RTDN_PUSH_SERVICE_ACCOUNT` (`email_verified`), `exp`; `packageName` | Play Console → Monetization setup → Real-time developer notifications: Pub/Sub topic. Topic'ga push obuna: endpoint `https://api.zornavo.com/presales/store/google/rtdn`, **Enable authentication**, service account (email'i — `GOOGLE_PLAY_RTDN_PUSH_SERVICE_ACCOUNT`), audience (`GOOGLE_PLAY_RTDN_AUDIENCE`). Play Console'da "Voided purchases" bildirishnomalarini yoqing |
| Zaxira: Google Play `voidedpurchases` | worker `presale.store-voided-poll`, har soat (:17) | Play Developer API (`GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`) | Service account'ga "View financial data" huquqi. Oraliq — `GOOGLE_PLAY_VOIDED_LOOKBACK_HOURS` (standart 72) |

Javoblar: imzo xato — Apple uchun 400 (`PRESALE_STORE_VERIFICATION_FAILED`), Pub/Sub uchun 401; kanal sozlanmagan — 503
(`PRESALE_STORE_NOT_CONFIGURED`); boshqa hodisa turlari (`TEST`, `CONSUMPTION_REQUEST`, Google `testNotification` va h.k.)
va bizda topilmagan tranzaksiya — 200 (qayd etiladi, qayta yuborilmaydi).

### Qaytarishni bekor qilish — kirishni tiklash

Bitta xizmat metodi: `PresaleRefundService.restore()` — Apple bildirishnomasi ham, admin tiklashi ham shu yerdan o'tadi.
Natija: xarid `paid` (`refund_state = none`, `restored_at`), to'lov `succeeded` (`refunded_minor = 0`), qo'llab-quvvatlovchi
raqami o'zgarmaydi, ledger'da joriy sikldagi `refund*` yozuvlarining aynan teskarisi (`refund_reversal` +,
`refund_commission_reversal` −, `refund_store_fee_reversal` −; qisman qaytarish ham aniq), audit `presale.refund_reversed`,
foydalanuvchiga `notifications.presale.restored` (4 til).

- **Ledger va payout hold.** `(purchase_id, type, cycle)` unikal: n-qaytarish va uning bekor qilinishi `cycle = n`, tiklangan
  xarid yana qaytarilsa — yangi sikl, hech narsa ikki marta hisoblanmaydi. Qayta kreditlangan pul
  `max(sotuvning available_at, hozir + xarid kanalining hold'i)` gacha ushlanadi (mahalliy 14 / Apple 76 / Google 46 kun;
  qaytarish ↔ tiklash tebranishi — chargeback xavfi belgisi, artistga darhol chiqarilmaydi; do'kon tiklangan pulni
  keyingi to'lovida qayta qo'shadi).
- **Navbatsiz hodisalar.** Har do'kon hodisasining vaqti — Apple `signedDate`, Google RTDN `eventTimeMillis`, `voidedpurchases`
  `voidedTimeMillis`, admin tiklashida tasdiq vaqti — xaridning `store_event_at` bilan solishtiriladi; eskisi (yoki tengi)
  e'tiborsiz (`payment_events.error = stale_event`). Xarid qatori `FOR UPDATE` bilan qulflanadi, shuning uchun parallel
  kelgan `REFUND` va `REFUND_REVERSED` ham to'g'ri tartibda qo'llanadi. `REFUND_REVERSED` `REFUND` dan oldin kelsa: xarid
  faol qoladi, `store_event_at` yangilanadi va keyin kelgan eski `REFUND` e'tiborsiz qoladi.
- **Tiklanmaydigan holatlar.** Presale bekor qilingan yoki foydalanuvchi shu presale uchun qayta sotib olgan bo'lsa —
  `conflict` (xarid `refunded` qoladi, audit `presale.refund_reversal_conflict`, `payment_events.error = restore_conflict`;
  admin qaror qiladi). Mahalliy provayderda pul qaytarilgan xarid tiklanmaydi (`PRESALE_NOT_RESTORABLE`).

| Manba | Avtomatikmi | Izoh |
| --- | --- | --- |
| Apple `REFUND_REVERSED` | **Ha** | Imzo tekshiruvi `REFUND` bilan bir xil; xarid `transactionId`, topilmasa `originalTransactionId` bo'yicha |
| Google Play | **Yo'q — admin** | Play qaytarishni bekor qilishni signal qilmaydi: RTDN'da faqat `voidedPurchaseNotification` (qaytarish) bor, `OneTimeProductNotification` faqat `PURCHASED`/`CANCELED`; `voidedpurchases` faqat bekor qilinganlarni ro'yxatlaydi ("bekor qilish bekor qilindi" elementi yo'q); voided xaridning `purchases.products.get` da qayta `PURCHASED` holatiga o'tishi hujjatlanmagan. Hujjatlangan signal yo'q — taxmin (polling) bilan kirish ochilmaydi |
| Click / Payme / Uzum / Octo | Yo'q (kerak emas) | Qaytarish provayderda yakuniy: Payme `CancelTransaction` (holat −2), Uzum `reverse` (−2), Click/Octo reversal — protokollarda "qaytarishni bekor qilish" yo'q |
| Admin "Tiklash" | Qo'lda, **to'rt ko'z** (`presale.restore`) | Do'kon xaridi `refunded` (masalan Google chargeback'ni artist foydasiga yutgan) yoki istalgan `manual_required` (pul hali qaytmagan, admin so'rovini bekor qilish) |

Admin tiklashi: `POST /admin/presales/purchases/:id/restore { reason }` (`billing.refund`, step-up) → 202 + to'rt ko'z so'rovi;
boshqa `billing.refund` egasi `POST /admin/approval-requests/:id/approve` qilganda bajariladi (so'rovchi o'zini tasdiqlay
olmaydi). Natija `restored` bo'lmasa so'rov `failed` (sababi bilan). Tiklashdan keyin worker `voidedpurchases` dagi eski
bekor qilish xaridni qayta yopmaydi (vaqti `store_event_at` dan eski). Admin panel: Erta tinglash → Xaridlar → "Tiklash".

## 4. Kontent himoyasi

Maqsad: muxlis havola orqali to'lab tinglaydi, lekin mp3 fayl sahifa manbasida, tarmoq yorlig'ida yoki ilovada ochiq ko'rinmaydi.

**Nima qilingan:**
1. **Shifrlangan HLS (AES-128).**
   - Audio faqat 6 soniyalik shifrlangan segmentlar sifatida beriladi.
   - Web'da `<audio src=mp3>` yo'q: ijro MSE orqali `hls.js` bilan.
   - API, mock va sahifa HTML'ida mp3/aac URL bo'lmasligini test tekshiradi (`apps/web/src/components/presale/presale.test.ts`, API e2e).
   - Yuklab olishga havola yoki `Content-Disposition` berilmaydi.
2. **Kalit = huquq.**
   - `GET /media/keys/:id` ijro bilan bir xil huquq qoidasini qo'llaydi: xaridor, jamoa, Premium erta kirish yoki premyeradan keyin.
   - Aks holda kalit uchun 404 qaytadi.
   - Javob sarlavhasi: `Cache-Control: no-store, private`.
3. **Kalit tokeni** (`x-zn-key-token`).
   - Tarkibi: HMAC(foydalanuvchi + sessiya + qurilma + resurs + muddat), qisqa TTL. Player uni muddati tugashidan oldin yangilaydi (`POST /media/key-token/:trackId`).
   - Kalit so'rovlari uchun rate limit bor.
   - Anomaliyalar (qurilma/IP ko'pligi, so'rovlar portlashi) `fraud_flags` ga yoziladi va admin ogohlantiriladi.
   - Bir vaqtdagi qurilmalar soni cheklangan (`stream_presale_max_devices`).
   - Native pleyer (AVPlayer/ExoPlayer) kalit so'roviga bearer qo'sha olmaydi. Shuning uchun API qurilmaga bog'langan tokenni autentifikatsiya sifatida qabul qiladi, bunda `X-Device-Id` majburiy va mos bo'lishi kerak, sessiya esa faol bo'lishi shart.
4. **Imzolangan, qisqa muddatli, keshlanmaydigan playlist/segment URL'lari.** Presale uchun `np=1` belgisi imzoga kiradi. CDN qoidasi: `np=1` bo'lgan so'rovlar `Cache-Control: no-store` bilan beriladi va query e'tiborsiz qoldiriladigan keshga tushmaydi. Buni Cloudflare Worker yoki qoidasida sozlash kerak (`infra/README.md` §3; aniq qadamlar va `curl` bilan tekshirish — [DEPLOY-SHARED-SERVER.md](DEPLOY-SHARED-SERVER.md) §5a "Cloudflare: oqim keshi").
5. **Preview — alohida rendition.** Worker birinchi `presale_preview_seconds` soniyadan alohida kalit bilan shifrlangan HLS tayyorlaydi: `hls/p/{presaleId}/{ver}/`. Sotib olmaganlar to'liq oqimga umuman kira olmaydi.
6. **Mobil:**
   - kalit tokenlari faqat xotirada saqlanadi (`apps/mobile/src/lib/streamKeyTokens.ts`);
   - offline nusxalar qurilmaga bog'liq kalit bilan shifrlangan (mavjud `zornavo-offline` moduli);
   - eksport yo'q;
   - `FLAG_SECURE` kerak emas, chunki bu audio.
7. **Forensic watermark — V1.1 seam.** `apps/api/src/presale/forensic-watermark.ts` interfeysi har xaridorga alohida belgilangan nusxa uchun tayyor. V1'da u no-op.

**Halol cheklovlar:**
- AES-128 HLS faylni yashiradi va oddiy nusxalashni (havolani ko'chirish, "Save as", yuklab olish menejeri) to'xtatadi. Lekin qat'iyatli foydalanuvchi dekodlangan ovozni yozib olishi mumkin: kalit brauzerda ochiladi, ekran yoki ovoz yoziladi. Hech qanday web himoya buni to'liq to'xtata olmaydi.
- Sichqonchaning o'ng tugmasini yoki devtools'ni bloklash xavfsizlik chorasi **emas**, shuning uchun qo'shilmagan.
- To'liq DRM (Widevine / FairPlay, EME + litsenziya serveri) kelajakdagi variant. Uning narxi bor: litsenziya servisi (DRMtoday, EZDRM, BuyDRM), FairPlay uchun Apple sertifikati, CMAF/CBCS qayta qadoqlash. Shunda ham analog yozib olish to'xtamaydi.
- Safari'da MSE bo'lmasa native HLS kalit so'roviga sarlavha qo'sha olmaydi. Bu holat faqat eski iOS Safari (web) uchun: token talab qilinadigan oqimlar (preview va premyeradan oldingi presale treklari) ochilmaydi. Mobil ilovani tavsiya qiling. iOS 17.1+ Safari'da ManagedMediaSource bor va `hls.js` uni ishlatadi.

## 5. API (qisqa)

- **Studio:**
  - `GET /studio/artist/presales`, `GET /studio/releases/:albumId/presale`, `POST /studio/presales`, `GET|PATCH /studio/presales/:id`;
  - `POST /studio/presales/:id/submit`, `/cancel`, `GET /studio/presales/:id/dashboard`;
  - leybl uchun: `GET /studio/label/presales`, `POST /studio/label/presales/:id/decision`.
- **Admin:** `GET /admin/presales`, `GET /admin/presales/:id`, `POST /admin/presales/:id/decision`, `/cancel`, `GET /admin/presales/purchases`, `POST /admin/presales/purchases/:id/refund`, `/mark-refunded`, `/restore` (to'rt ko'z `presale.restore`).
- **Tinglovchi:**
  - `GET /presales/config`, `/premieres`, `/by-album/:albumId`, `/:id?platform=`;
  - `POST /:id/preview`, `GET /:id/tracks`, `POST /:id/checkout`, `GET /presales/purchases/:id`;
  - `POST /:id/store/apple`, `/store/google`, `POST|DELETE /:id/remind`;
- **Do'konlar (server-to-server):** `POST /presales/store/apple/notifications`, `POST /presales/store/google/rtdn` (3-bo'lim, "Do'kon qaytarishlari").
  - `GET /me/supporter-badges`, `GET /users/:id/supporter-badges` (foydalanuvchi `showSupporterBadges=false` qilgan bo'lsa — bo'sh).
- **Media:** `GET /media/keys/:keyId` (sarlavha `x-zn-key-token`), `POST /media/key-token/:trackId`.

Kontraktlar `packages/shared/src/contracts/presale.ts` faylida. Xato kodlari `PRESALE_*` va `STREAM_*` 4 tilda (`api-errors`).

## 6. Yuridik va operatsion TODO (yurist / soliq maslahatchisi bilan tekshiring)

- [ ] **Fiskal model.**
  - Platforma raqamli kontentni o'z nomidan sotadimi yoki artist nomidan agent sifatida sotadimi? Bundan fiskal chekdagi agent belgisi, IKPU va QQS kelib chiqadi (`presale_fiscal`).
  - Do'kon xaridlarida merchant of record Apple yoki Google bo'ladi: chekni ular beradi. Bizning fiskal chekimiz faqat mahalliy provayderlar uchun.
- [ ] **Artistga to'lov maqomi.** To'lov royalti, xizmat haqi yoki agentlik daromadimi? Jismoniy shaxs, YaTT va o'zini o'zi band qilgan uchun soliq ushlash qoidalari qanday? Ledger buni ajratib saqlaydi. To'lov jarayoni `docs/PAYOUTS.md` bilan birlashtiriladi.
- [ ] **Qaytarish siyosati matni** (ommaviy oferta). Bekor qilish yoki premyera > N kun kechiksa qaytarish, raqamli kontentni qaytarishning cheklovlari.
- [ ] **Huquq kafolati matni** (artist relizni sotishga haqli, leybl roziligi). Hozir u checkbox va vaqt belgisi ko'rinishida.
- [ ] **Do'kon qoidalari.** iOS `local` va `web_only` kanallari, Google alternativ billing (3-bo'lim).
- [x] **Do'kon qaytarishlari.** App Store Server Notifications V2 (`REFUND`/`REVOKE`; `REFUND_REVERSED` — avtomatik tiklash), Google RTDN (`voidedPurchaseNotification`) va worker `voidedpurchases` zaxirasi ulangan (3-bo'lim). Ishga tushirishdan oldin: App Store Connect va Play Console/Pub/Sub sozlamalari, env (`GOOGLE_PLAY_RTDN_*`), Apple sandbox va Play test qaytarishi bilan qurilmada sinov (7-bo'lim).
  - Bizning tomondan boshlangan qaytarish (admin "qaytarish") do'kon xaridida hali ham `manual_required`: pul do'kon kabinetidan qaytariladi, keyin do'kon bildirishnomasi xaridni avtomatik `refunded` qiladi (yoki admin "qaytarildi deb belgilash").
- [ ] **Karta velocity.** Karta darajasidagi limitlar provayder tomonida (Click, Payme, Uzum, Octo antifrod). Bizda faqat foydalanuvchi va qurilma darajasida.
- [x] **Profildagi qo'llab-quvvatlovchi belgilari** ommaviy (`/users/:id/supporter-badges`). Foydalanuvchi ularni sozlamalarda yashira oladi: `PATCH /me { showSupporterBadges: false }` (`users.preferences`, standart — ko'rinadi). Web: Sozlamalar → Maxfiylik; mobil: Profil → Maxfiylik va maʼlumotlar. Yashirilganda ommaviy endpoint bo'sh ro'yxat qaytaradi; `/me/supporter-badges` o'zgarmaydi.

## 7. Qurilmada tekshirish (CI'da qilinmaydi)

**iOS (TestFlight yoki dev client, sandbox akkaunt):**
1. App Store Connect'da consumable mahsulot yarating (masalan `com.zornavo.presale.tier15000`) va uni `presale_store_products.ios` ga qo'shing.
2. API'da `APPLE_IAP_*` sozlang, `APPLE_IAP_ALLOW_SANDBOX=true`.
3. `presale_channel_ios = apple_iap`. Presale sahifasini oching, "Sotib olish va hoziroq tinglash" tugmasini bosing, sandbox xaridni tasdiqlang. Natijada xarid `paid` bo'lishi, supporter raqami ko'rinishi va "Tinglash" ishlashi kerak.
4. Xarid paytida ilovani yoping va qayta oching. Yakunlanmagan tranzaksiya qayta yuboriladi, ikkinchi xarid yaratilmaydi.
5. Bekor qilish: xato toast'i chiqadi, server chaqirilmaydi.

**Android (Play Console internal testing, litsenziya tester):**
1. Consumable mahsulotni (`presale_tier_15000`) `presale_store_products.android` ga qo'shing.
2. `GOOGLE_PLAY_*` sozlang. Service account'ga Play Console'da "View financial data, orders" va "Manage orders" huquqlari kerak.
3. `ANDROID_DISTRIBUTION=play` build bilan 3–5 qadamlarni takrorlang.
4. Kutilayotgan to'lov (sekin karta): "To'lov do'konda tasdiqlanishini kutmoqda" xabari chiqadi. Tasdiqlangach, ilova qayta ochilganda xarid tiklanadi.

**Do'kon qaytarishlari:**
- iOS: App Store Connect → App Store Server Notifications → "Request a Test Notification" — `payment_events` da `app_store.TEST` paydo bo'ladi (imzo tekshiruvi ishlayapti). Sandbox xaridni qaytarish: sandbox akkauntda "Report a Problem"/StoreKit Testing refund → `REFUND` keladi, xarid `refunded`, "Tinglash" yopiladi.
- iOS `REFUND_REVERSED`: sandbox'da uni qo'lda chaqirib bo'lmaydi — mantiq e2e'da (`presale-refund-reversal.e2e-spec.ts`) haqiqiy JWS bilan tekshirilgan; prodda birinchi hodisani `payment_events` (`app_store.REFUND_REVERSED`) va audit (`presale.refund_reversed`) orqali kuzating.
- Android: Play Console → RTDN → "Send test notification" — `google_play.test`. Order management'da test xaridni "Refund" (va "Revoke entitlement") qiling → `google_play.voided`, xarid `refunded`. RTDN o'chiq bo'lsa ham keyingi soatda worker (`presale.store-voided-poll`) uni ushlashi kerak.

**Android APK (`ANDROID_DISTRIBUTION=apk`):** `local` kanali. Ilova ichidagi brauzerda Click yoki Payme sandbox orqali to'lang. Ilova `zornavo://presale/return` ga qaytadi va holat `paid` bo'ladi.

**Shifrlangan ijro:**
- iOS va Android'da xaridor presale trekini tinglay olishi kerak: AVPlayer/ExoPlayer kalit so'roviga `x-zn-key-token` va `X-Device-Id` sarlavhalarini qo'shadi.
- Sotib olmagan akkauntda faqat 30 soniyalik preview ishlaydi.
- Uchinchi qurilmada `STREAM_CONCURRENCY_LIMIT` chiqadi (standart `stream_presale_max_devices = 2`).

**web_only:** `presale_channel_ios = web_only` bo'lganda ilovada faqat "Hisobingizda ochiladi" ko'rinadi: narx ham, havola ham yo'q.
