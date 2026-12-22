# Zornavo — ma'lumotlar bazasi

PostgreSQL 16, Prisma 6. Sxema: [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma)
(127 model, 100 enum). Migratsiyalar: `apps/api/prisma/migrations/`:

| Migratsiya | Nima |
| --- | --- |
| `20261222133229_init` | Prisma yaratgan: barcha jadvallar, enumlar, indekslar, FK'lar |
| `20261222140000_db_hardening_partitioning` | Qo'lda yozilgan: partitsiyalash, CHECK cheklovlari, append-only triggerlar, `NULLS NOT DISTINCT` indekslar |

Sxema barcha bosqichlar uchun **to'liq** loyihalangan: hozir endpointlari yo'q bo'limlar (to'lovlar, reklama,
royalti, shartnomalar, admin operatsiyalari) uchun ham jadvallar tayyor. Keyingi o'zgarishlar faqat qo'shimcha
(expand/contract) bo'lishi kerak: deploy'da migratsiyalar qaytarilmaydi.

---

## 1. Umumiy qarorlar

| Mavzu | Qaror | Nima uchun |
| --- | --- | --- |
| ID | `uuid(7)` (`@db.Uuid`), Prisma yaratadi | Vaqt bo'yicha tartiblangan, B-tree indekslar fragmentatsiyasi kam, ID'ni taxmin qilib bo'lmaydi (IDOR'ga qarshi qo'shimcha qatlam) |
| Vaqt | `timestamptz(3)`; sana (reliz, statistika kuni) — `date` | Barcha vaqt UTC, ko'rsatishda `Asia/Tashkent` |
| Pul | `BigInt` **minor birlikda** (tiyin, 1 so'm = 100) + `currency CHAR(3)` (default `UZS`) | Float yo'q, yaxlitlash xatosi yo'q. CHECK: pul ustunlari manfiy emas (ledger'dan tashqari) |
| Foiz | basis point (`*_bps`, 10000 = 100%); royalti ulushi — `share_ppm` (1 000 000 = 100%) | Butun sonlar bilan aniq hisob |
| Nomlar | Prisma'da camelCase, bazada snake_case (`@map`/`@@map`) | SQL va analitika uchun qulay |
| Enumlar | PostgreSQL enum; ro'yxatlar `packages/shared/src/{enums,domain-enums}.ts` bilan **bir xil** | Unit test (`src/prisma/enum-consistency.spec.ts`) har bir Prisma enumini shared bilan solishtiradi |
| Yumshoq o'chirish | `deletedAt` — foydalanuvchi, artist, leybl, albom, trek, video, pleylist, izoh | Royalti/audit tarixi buzilmaydi; GDPR-o'chirish `DataRequest` orqali anonimlashtirish bilan |
| `metadata Json?` | Ko'p jadvallarda | Kelajakdagi kichik maydonlar uchun migratsiyasiz joy (indekslanmaydi, biznes mantiq uchun emas) |
| Aktyor ustunlari | `reviewedById`, `createdById`, `approvedById` ... **FK emas** | Admin o'chirilganda ham tarix saqlanadi |
| Shifrlangan maydonlar | `...Enc` bilan tugaydi: AES-256-GCM, `v<keyVersion>:<iv>:<tag>:<ct>` | Kalit rotatsiyasi (`docs/SECURITY.md`) |
| Polimorf havolalar | `targetType` (enum) + `targetId` | Moderatsiya, shikoyat, fraud, ulashish, featured — FK yo'q, ilova tekshiradi |
| Matn qidiruv | `pg_trgm` kengaytmasi; asosiy qidiruv Meilisearch'da | DB fallback va admin qidiruv uchun |

### Huquq egasi (artist yoki leybl)

Trek/albom/video kimga tegishli ekani — **`rightsHolderType` + `ownerArtistId` / `ownerLabelId`**.
CHECK cheklovi aynan bittasi to'ldirilganini kafolatlaydi:

```sql
CHECK ((rights_holder_type = 'artist' AND owner_artist_id IS NOT NULL AND owner_label_id IS NULL)
    OR (rights_holder_type = 'label'  AND owner_label_id  IS NOT NULL AND owner_artist_id IS NULL))
```

Xuddi shu naqsh (`holderType` + `artistId`/`labelId`) `track_rights_splits`, `royalty_statements`,
`ledger_entries`, `payout_accounts`, `payout_requests`, `payouts` jadvallarida. Bu ikkita nullable FK
polimorf `holderId` dan yaxshiroq: FK yaxlitligi saqlanadi, `ON DELETE RESTRICT` pul bog'langan artist/leyblni
o'chirishga yo'l qo'ymaydi.

- **Ijrochi** (kim kuylagan) — `track_artists` (primary/featured/remixer...), **kredit** (muallif, bastakor,
  prodyuser) — `track_credits`. Huquq egasi ijrochidan farq qilishi mumkin (leybl relizi).
- **Leybl ↔ artist**: `label_artists` (status, muddati, `canUpload`/`canEditProfile`/`canViewRevenue`).
  Leybl o'z artistlarini bitta kabinetdan boshqaradi; artistning ham o'z kabineti bor — ruxsatlarni leybl beradi.
- **Ruxsat tekshiruvi** markazlashgan: `apps/api/src/policy/policy.service.ts` (artist a'zosi roli,
  leybl a'zosi roli `viewer < manager < owner`, `label_artists` bayroqlari). Ruxsat yo'q bo'lsa **404**
  (mavjudlikni oshkor qilmaydi). E2E test: `test/policy.e2e-spec.ts`.

---

## 2. Jadval guruhlari

### 2.1 Akkauntlar, autentifikatsiya, xavfsizlik

| Jadval | Vazifasi |
| --- | --- |
| `users` | Profil: `displayName`, `phone`/`email` (unikal, email kichik harfda — CHECK), `locale` (`uz-Latn`, `uz-Cyrl`, `ru`, `en` — CHECK), `hideExplicit`, `status`, `deletedAt` |
| `auth_identities` | Kirish usullari: phone, email (argon2id `passwordHash`), google, telegram. `@@unique([provider, providerUserId])`. Bitta userga bir nechta identity (bog'lash) |
| `sessions` | **Refresh token oilasi**: `refreshTokenHash` (sha256), `generation`, `transport` (bearer/cookie), `mfaVerifiedAt`, `reauthenticatedAt` (step-up), `impersonationId`, `revokedAt`/`revokeReason`. Eski token qayta ishlatilsa butun sessiya bekor |
| `devices` | O'rnatish ID (`X-Device-Id`), platforma, oxirgi IP; `blockedAt` — qurilmani bloklash |
| `user_roles` | `listener`, `artist`, `label`, `moderator`, `admin`, `super_admin` |
| `mfa_factors`, `mfa_recovery_codes` | TOTP (`secretEnc` shifrlangan, `lastUsedStep` — qayta ishlatishga qarshi), zaxira kodlar sha256 xesh |
| `otp_codes` | SMS kod HMAC xeshi, `purpose`, `attempts`/`maxAttempts`, `expiresAt`, `consumedAt` |
| `sms_logs` | Har bir urinish: provayder, holat, maskalangan matn, javob, davomiylik |
| `user_bans` | To'liq yoki qisman (izoh, yuklash ...) blok, muddat, sabab |
| `data_requests` | Ma'lumotlarni eksport/o'chirish so'rovlari (GDPR/O'zR qonuni), holat va natija fayli |
| `permissions`, `admin_roles`, `role_permissions`, `admin_role_assignments` | **Moslashuvchan admin rollari**: tizim rollari ustiga qo'shimcha ruxsat to'plamlari (moderator, katalog muharriri, moliya, support, marketing — seed) |
| `admin_login_history` | Admin kirishlari (IP, UA, natija, 2FA) |
| `ip_allowlist` | Admin panel uchun ruxsat etilgan CIDR (`inet`) |
| `impersonation_sessions` | Admin "foydalanuvchi nomidan ko'rish": kim, kimni, sabab, muddat, faqat o'qish bayrog'i; sessiya `impersonationId` bilan bog'lanadi |
| `approval_requests` | **To'rt ko'z** tamoyili: xavfli amal (payout, takedown, rol berish) ikkinchi admin tasdig'ini kutadi |

### 2.2 Katalog

| Jadval | Vazifasi |
| --- | --- |
| `artists` | Profil, `verifiedAt`, `isClaimable` (seed qilingan profilni haqiqiy artist egallashi uchun), statistik hisoblagichlar (denormalizatsiya) |
| `artist_members` | Artist kabinetiga kirish huquqi (owner/manager) — guruh a'zolari, menejer |
| `artist_events` | Konsertlar |
| `labels`, `label_members` | Leybl va uning xodimlari (owner/manager/viewer) |
| `label_artists` | Leybl ↔ artist shartnomaviy bog'lanish va ruxsatlar |
| `label_invitations` | Leybl artistni yoki xodimni taklif qiladi (token xeshi, muddat) |
| `partner_applications` | artist.zornavo.com / leybl.zornavo.com arizalari (hujjatlar, ko'rib chiqish) |
| `artist_profile_claims` | Mavjud profilni egallash so'rovi (dalillar, moderatsiya) |
| `genres`, `moods` | `nameI18n` JSON (4 til), rang, tartib |
| `albums`, `album_artists` | Reliz (`type`: album/single/ep/compilation), `upc`, `releaseDate`, `releaseAt` (rejali chiqish), `earlyAccessAt` (premium uchun erta kirish), `status`, takedown maydonlari |
| `tracks`, `track_artists`, `track_credits`, `track_moods` | `isrc`, `explicit`, `durationMs`, `status`, `publishedAt`, `royaltyHold` (nizo paytida royalti to'xtatiladi), takedown (`takedownReason`, `takenDownAt`) |
| `track_rights_splits` | Huquq egalari orasida ulush (`shareBps`, `validFrom`/`validTo`). Bo'sh bo'lsa — 100% huquq egasiga |

Holat oqimi (`ContentStatus`): `draft → processing → in_review → scheduled/published`, `rejected`, `taken_down`.
Treklar **avval moderatsiyadan o'tadi**, keyin chiqadi.

### 2.3 Media

| Jadval | Vazifasi |
| --- | --- |
| `media_assets` | R2'dagi har bir fayl: `kind` (audio/image/video/document), `usage`, bucket/key, hajm, MIME, sha256, `status` (pending_upload → uploaded → processing → ready/failed, deleted), `parentId` (asl fayl → transkod variantlari: 96/160/320 kbps, HLS), `loudnessLufs`, `waveform`, `fingerprint`, `encryptionKeyId` |
| `media_encryption_keys` | HLS AES-128 kalitlari (`keyEnc` shifrlangan); `/media/keys/:id` faqat ruxsati borlarga |
| `audio_fingerprint_matches` | Dublikat/mualliflik huquqi tekshiruvi natijalari |
| `lyrics` | Oddiy matn va sinxron (LRC/so'z darajasida JSON), til, manba, moderatsiya |
| `videos`, `video_artists` | Klip/live/lyric video, sifatlar |
| `ringtones`, `ringtone_downloads` | Rington kesmalari |

### 2.4 Moderatsiya va huquqlar

| Jadval | Vazifasi |
| --- | --- |
| `moderation_items` | Navbat: polimorf maqsad (trek, albom, video, matn, izoh, artist profili ...), holat, tayinlangan moderator, SLA |
| `moderation_decisions` | **Append-only**: har bir qaror (approve/reject/request_changes/takedown) va sabab kodlari |
| `moderation_reasons` | Sabablar katalogi (i18n) — seed |
| `reports` | Foydalanuvchi shikoyatlari |
| `copyright_claims`, `claim_disputes` | Mualliflik da'volari va e'tirozlar (DMCA-ga o'xshash jarayon); da'vo paytida `tracks.royaltyHold` |
| `fraud_flags` | Shubhali tinglashlar (bot, takroriy, VPN fermalar): `excludeFromRoyalty` + davr — royalti hisobidan chiqariladi |

### 2.5 Kutubxona

`track_likes`, `album_likes`, `playlist_likes`, `video_likes` — **alohida jadvallar** (polimorf `likes` emas):
FK yaxlitligi, kichik indekslar, "liked songs" tezkor.
`playlists` (`kind`: user/editorial/system, `visibility`, `shareToken` — havola orqali ulashish,
`editorialStatus` + `publishAt` — tahririyat pleylistlarini rejali chiqarish), `playlist_tracks` (`rank` —
lexorank, `COLLATE "C"`: qayta tartiblash bitta qatorni yangilaydi), `artist_follows`, `user_follows`,
`play_history` (foydalanuvchiga ko'rinadigan "yaqinda tinglangan", qisqa, o'chirsa bo'ladi), `downloads`
(offline: `keyVersion`, `licenseExpiresAt`, `lastValidatedAt` — premium tugasa bekor), `search_history`, `playback_state` (qurilmalar orasida davom ettirish),
`wrapped_reports` (yillik yakun).

### 2.6 Ijtimoiy

`comments` (trek **yoki** video — CHECK `num_nonnulls(track_id, video_id) = 1`), `comment_likes`, `shares`,
`notifications`, `notification_deliveries` (kanal bo'yicha yetkazish), `push_tokens` (FCM/APNs),
`notification_preferences`, `push_campaigns` (admin: segment, rejali yuborish, statistika).

### 2.7 Tinglash hisobi va statistika

| Jadval | Vazifasi |
| --- | --- |
| `play_events` | **Har bir tinglash** (xom hodisa): trek, huquq egasi (o'sha paytdagi — keyin egasi o'zgarsa ham tarix to'g'ri), tinglangan ms, `counted` (≥ `min_play_seconds`), `skipped`, premium, platforma, IP, mamlakat/shahar, `fraudFlagged`. **Oylik partitsiyalangan**, FK yo'q (yozish tezligi; o'chirilgan trek tarixini saqlash) |
| `daily_track_stats`, `daily_artist_stats`, `daily_platform_stats` | Kunlik agregatlar (worker hisoblaydi): tinglashlar, noyob tinglovchilar, manba/mamlakat/platforma bo'yicha JSON. Kabinet grafiklari shulardan o'qiydi |
| `charts`, `chart_entries` | Kunlik/haftalik/oylik chartlar (janr, mamlakat bo'yicha) |

### 2.8 Shartnomalar

`contract_templates` → `contract_versions` (versiyalangan, `status`) → `contract_version_texts` (har til uchun
matn, sha256) → `contract_signatures`. Imzo usuli (`SignatureMethod`): `sms_otp` (hozir), `checkbox`,
`e_imzo` (keyin; ERI uchun `eimzoSignature`, `eimzoCertificate` maydonlari tayyor),
`manual_upload`. Imzo yozuvi **o'chirilmaydi** va faqat `superseded_at`, `revoked_at`, `revoke_reason`,
`pdf_*` o'zgarishi mumkin (trigger `zv_contract_signature_guard`). Matn xeshi (`textSha256`), IP, UA, qurilma, `otpCodeId`, imzolovchi telefoni saqlanadi —
dalil sifatida.

### 2.9 Obuna va to'lovlar

| Jadval | Vazifasi |
| --- | --- |
| `plans`, `plan_prices` | Tariflar (individual, duo, oila, talaba) va narxlar (oy/yil, trial). `features` JSON |
| `subscriptions`, `subscription_members`, `subscription_events` | Obuna holati (pending/trialing/active/past_due/paused/canceled/expired; grace — `subscription_grace_days` sozlamasi), oila a'zolari, holat tarixi |
| `payment_methods` | Saqlangan karta (Payme/Click/Uzum tokeni `providerTokenEnc` shifrlangan, faqat oxirgi 4 raqam va brend) |
| `payments`, `payment_events` | To'lov va provayder webhook hodisalari (xom payload, imzo tekshiruvi natijasi) |
| `idempotency_keys` | API va webhook idempotentligi: kalit + so'rov xeshi + saqlangan javob, muddat |
| `refunds` | Qaytarishlar |
| `fiscal_receipts` | Soliq (OFD) cheklari: holat, fiskal belgi, QR |
| `promo_codes`, `promo_redemptions` | Promo-kodlar (KATTA harf — CHECK) |
| `student_verifications` | Talaba tarifi uchun tasdiq |

`BillingProvider` = `PAYMENT_PROVIDERS` (payme, click, uzum ...) + `app_store`, `google_play`, `promo`, `manual`.

### 2.10 Reklama

`advertisers`, `advertiser_members` (keyin adv.zornavo.com kabineti uchun), `ad_campaigns` (budjet, muddat,
targeting, chastota), `ad_creatives` (banner/video/audio, moderatsiya), `ad_impressions` va `ad_clicks`
(**oylik partitsiyalangan**), `daily_ad_stats`. Hozir reklamani admin qo'yadi.

### 2.11 Royalti va to'lovlar (san'atkor/leyblga)

| Jadval | Vazifasi |
| --- | --- |
| `royalty_periods` | Oylik davr: daromad yig'indisi, komissiya/soliq, platforma ulushi, **pul hovuzi**, hisoblangan tinglashlar, yaxlitlash qoldig'i, holat (open → calculating → calculated → approved → closed) |
| `royalty_revenue_inputs` | Davr daromadlari manbalar bo'yicha (obuna, reklama, boshqa) — admin kiritadi/worker yig'adi |
| `royalty_statements`, `royalty_statement_lines` | Har bir huquq egasi uchun hisobot va trek bo'yicha qatorlar. `UNIQUE NULLS NOT DISTINCT (period_id, holder_type, artist_id, label_id)` |
| `ledger_entries` | **Append-only buxgalteriya daftari**: `royalty` (+), `payout` (−), `payout_reversal`, `adjustment`, `fee`, `tax_withholding`. Balans = yig'indi |
| `payout_accounts` | Bank/karta rekvizitlari (`detailsEnc` shifrlangan), tasdiqlash holati |
| `payout_requests`, `payouts` | Pul yechish so'rovi (min summa — `payout_min_amount_minor`), to'rt ko'z tasdig'i, bajarilgan to'lov |

### 2.12 Kontent boshqaruvi (admin)

`home_layout_sections` (bosh sahifa bloklari: tur, manba, tartib, til/platforma targeting, rejali ko'rsatish),
`featured_items` (premyeralar, bannerlar, "tavsiya etilgan" — `startsAt`/`endsAt` jadvali), `cms_pages` +
`cms_page_contents` (har til uchun sahifa: shartlar, FAQ), `translation_overrides` (UI tarjimalarini
deploy'siz o'zgartirish), `app_versions` (minimal/so'nggi mobil versiya — majburiy yangilash).

### 2.13 Admin operatsiyalari

`support_tickets` + `ticket_messages` (murojaatlar: kategoriya, prioritet, tayinlash, ichki izohlar),
`bulk_import_jobs` + `bulk_import_rows` (CSV/DDEX katalog importi, qator bo'yicha xato), `entity_changes`
(metadata o'zgarishlari tarixi: kim, qachon, oldin/keyin JSON — DELETE taqiqlangan), `entity_merges`
(dublikat artist/albom/trekni birlashtirish jurnali — qaytarish uchun).

### 2.14 Tizim

`settings` (kalit → JSON qiymat; registr `apps/api/src/settings/settings.registry.ts`, `isPublic` — mijozlarga
ochiq; texnik ishlar rejimi `maintenance_mode` shu yerda), `feature_flags` (rollout 0–100 — CHECK, targeting
JSON: rol, platforma, versiya, user ID), `audit_logs` (**append-only**: aktyor, amal, obyekt, IP, UA,
requestId, oldin/keyin).

---

## 3. Royalti hisobi (pro-rata, Spotify modeli)

Hisob xom `play_events` dan (agregatlardan emas) — qayta hisoblash va audit mumkin bo'lishi uchun.

```
Sof daromad      N = Σ(royalty_revenue_inputs.gross − fees − taxes)          -- davr uchun
Hovuz            P = N − ⌊N × platform_share_bps / 10000⌋                    -- default 30% platformaga
Hisoblanadigan tinglash:  counted = true
                          AND fraud_flagged = false
                          AND fraud_flags(excludeFromRoyalty, davr) bilan mos kelmaydi
                          AND trek royaltyHold = false
Jami T = Σ hisoblanadigan tinglashlar
Trek t ulushi    A_t = ⌊P × plays_t / T⌋
Huquq egasi h    A_h = Σ_t ⌊A_t × share_bps(t,h) / 10000⌋                     -- track_rights_splits (yo'q bo'lsa 100% egaga)
Qoldiq           P − Σ A_h  →  royalty_periods.rounding_remainder_minor  (keyingi davrga/platformaga)
```

- `play_events.rights_holder_*` tinglash paytidagi egani saqlaydi; split'lar `validFrom/validTo` bo'yicha
  tinglash vaqtiga mos olinadi.
- Tasdiqlangandan keyin har bir statement → `ledger_entries` (`royalty`). To'lov → `payout`.
  Daftar o'zgarmaydi; xato faqat teskari yozuv (`adjustment`) bilan tuzatiladi.
- Hammasi butun sonlarda (BigInt), qoldiq yo'qolmaydi.

---

## 4. Partitsiyalash

`play_events`, `ad_impressions`, `ad_clicks` — `PARTITION BY RANGE (occurred_at)`, oylik:
`play_events_2026_12`, ..., va `play_events_default` (kutilmagan sana uchun).

- PK `(id, occurred_at)` — PostgreSQL partitsiyalangan jadvalda PK partitsiya kalitini o'z ichiga olishi shart.
  Shuning uchun bu jadvallarga FK qo'yilmagan.
- Funksiyalar (migratsiyada): `zv_create_monthly_partition(parent, month_start)` va
  `zv_ensure_monthly_partitions(parent, months_back, months_ahead)` — idempotent.
- **Partitsiya yaratish DDL — faqat migrator roli bilan** (`zornavo_migrator`), ilova roli (`zornavo_app`) bilan
  emas. `apps/api/scripts/migrate.sh` har deploy'da `prisma migrate deploy` dan keyin
  `prisma/sql/ensure-partitions.sql` ni bajaradi (12 oy oldinga). Bundan tashqari oyiga bir marta shu skriptni
  migrator ulanishi bilan ishga tushiruvchi cron/job kerak (deploy uzoq bo'lmasa ham partitsiyalar tugamasin).
  Default partitsiyaga tushgan qatorlar — ogohlantirish belgisi.
- Eski partitsiyalar: 13+ oydan keyin `DETACH` → arxiv (R2, Parquet) → `DROP`. Agregatlar va royalti
  hisobotlari saqlanib qoladi.
- `prisma migrate diff` partitsiyalarni "drift" deb ko'rmaydi (tekshirilgan: "No difference detected").

## 5. Yaxlitlik: CHECK, triggerlar, indekslar

- **CHECK**: huquq egasi (yuqorida), `share_bps` 0..10000, pul ≥ 0, izoh maqsadi, `users.locale`, email kichik
  harf, promo kod katta harf, feature flag rollout 0..100.
- **Append-only** (`zv_forbid_modification` trigger): `audit_logs`, `ledger_entries`, `moderation_decisions`
  (UPDATE va DELETE taqiqlangan), `entity_changes` (DELETE taqiqlangan). E2E testda audit yozuvini
  o'zgartirish/o'chirish xato berishi tekshiriladi. (`TRUNCATE` trigger'ni chetlab o'tadi — faqat testlar uchun.)
- `contract_signatures`: o'chirish taqiqlangan, faqat ruxsat etilgan ustunlar o'zgaradi.
- `NULLS NOT DISTINCT` unikal indekslar: `royalty_statements`, `charts` (NULL ustunli kalitlarda dublikat bo'lmasin).
- Indekslar: har bir FK, ro'yxat so'rovlari (`(status, createdAt)`, `(userId, createdAt)`), statistika
  (`(trackId, occurredAt)`, `(rightsHolderId, occurredAt)`).

## 6. Ulanishlar (prod)

- Ilova: `DATABASE_URL` — PgBouncer **transaction** pool (`?pgbouncer=true&connection_limit=10`): Prisma
  prepared statement'larni o'chiradi. Ilova LISTEN/NOTIFY, advisory lock, sessiya o'zgaruvchilarini
  ishlatmaydi (sozlamalar keshi Redis pub/sub orqali).
- Migratsiya: `MIGRATE_DATABASE_URL` — PgBouncer **session** pool (`zornavo_migrate`), `zornavo_migrator` roli.
  `scripts/migrate.sh` `pgbouncer=true` URL bilan ishlashdan bosh tortadi.
- `pg_trgm` kengaytmasi birinchi migratsiyada yaratiladi — migrator roli bunga huquqli bo'lishi yoki
  kengaytma oldindan o'rnatilgan bo'lishi kerak.

## 7. Spetsifikatsiyadan chetlanishlar

- `likes` o'rniga 4 ta alohida like jadvali (FK, tezlik).
- `play_history` (foydalanuvchi uchun, o'chirsa bo'ladi) va `play_events` (hisob uchun, o'zgarmaydi) alohida.
- Refresh tokenlar alohida jadvalda emas: `sessions` qatori = token oilasi (`generation` bilan rotatsiya,
  qayta ishlatilsa oila bekor).
- `users.locale` enum emas, `VARCHAR` + CHECK (yangi til qo'shish oson).
