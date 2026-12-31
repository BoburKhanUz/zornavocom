# Zornavo — ma'lumotlar bazasi

PostgreSQL 16, Prisma 6. Sxema: [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma)
(136 model, 104 enum). Migratsiyalar: `apps/api/prisma/migrations/`:

| Migratsiya | Nima |
| --- | --- |
| `20261222133229_init` | Prisma yaratgan: barcha jadvallar, enumlar, indekslar, FK'lar (+ boshida qo'lda: `uuidv7()` SQL funksiyasi — `play_events.id` default'i) |
| `20261222140000_db_constraints_partitioning` | Qo'lda yozilgan: partitsiyalash (UTC, default bo'limsiz), CHECK'lar, partial/ifodali unikal indekslar, `btree_gist` EXCLUDE, triggerlar, `NULLS NOT DISTINCT` |

Production bazasi hali yo'q edi, shuning uchun sxema ko'rib chiqishidan keyin migratsiyalar **bitta toza init**ga
siqildi. Bundan keyin o'zgarishlar faqat yangi migratsiya bilan, qo'shimcha (expand/contract) tarzda: deploy'da
migratsiyalar qaytarilmaydi. Drift tekshiruvi:
`prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url …`
bo'sh natija berishi shart (qo'lda yozilgan partial/ifodali indekslar uchun Prisma'da mos oddiy `@@index` bor).

> **Qoralama (draft, may change)** belgisi bilan ko'rsatilgan bo'limlarda hali endpoint/servis yo'q: sxema
> loyihalangan va cheklovlar qo'yilgan, lekin birinchi ishlatilishida kichik qo'shimcha migratsiya bo'lishi mumkin.

---

## 1. Umumiy qarorlar

| Mavzu | Qaror | Nima uchun |
| --- | --- | --- |
| ID | `uuid(7)` (`@db.Uuid`), Prisma yaratadi; `play_events.id` — DB default `uuidv7()` (SQL funksiya) | Vaqt bo'yicha tartiblangan, B-tree indekslar fragmentatsiyasi kam, ID'ni taxmin qilib bo'lmaydi (IDOR'ga qarshi qo'shimcha qatlam) |
| Vaqt | `timestamptz(3)`; sana (reliz, statistika kuni) — `date` | Barcha vaqt UTC, ko'rsatishda `Asia/Tashkent` |
| Pul | `BigInt` **minor birlikda** (tiyin, 1 so'm = 100) + `currency CHAR(3)` (default `UZS`) | Float yo'q, yaxlitlash xatosi yo'q. CHECK: pul ustunlari manfiy emas (ledger'dan tashqari) |
| Foiz | basis point (`*_bps`, 10000 = 100%); royalti ulushi — `share_ppm` (1 000 000 = 100%) | Butun sonlar bilan aniq hisob |
| Nomlar | Prisma'da camelCase, bazada snake_case (`@map`/`@@map`) | SQL va analitika uchun qulay |
| Enumlar | PostgreSQL enum; ro'yxatlar `packages/shared/src/{enums,domain-enums}.ts` bilan **bir xil** | Unit test (`src/prisma/enum-consistency.spec.ts`) har bir Prisma enumini shared bilan solishtiradi |
| Yumshoq o'chirish | `deletedAt` — foydalanuvchi, artist, leybl, albom, trek, video, pleylist, izoh | Royalti/audit tarixi buzilmaydi; GDPR-o'chirish `DataRequest` orqali anonimlashtirish bilan |
| Unikallik | Telefon/email/username, slug'lar, UPC, matn tili — Prisma `@unique` **emas**: SQL'da `UNIQUE (lower(col)) WHERE deleted_at IS NULL`, Prisma'da oddiy `@@index` | O'chirilgan/anonimlashtirilgan yozuv qiymatni band qilmaydi; registrga sezgir emas. Slug'lar kichik harfda (CHECK) — oddiy tenglik indeksdan foydalanadi. Ilova `findFirst({ where: { email, deletedAt: null } })` ishlatadi |
| FK indekslari | **Har bir FK** ustuni indekslangan (birinchi ustun sifatida); aktyor ustunlari FK emas va indekslanmaydi | Kaskad/RESTRICT tekshiruvi va JOIN'lar ketma-ket skanersiz |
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
  Mahsulot qarori: **artist bir vaqtda bir nechta leyblda faol bo'lishi mumkin**. Bitta (leybl, artist)
  juftligida bitta faol bog'lanish — `label_artists_one_active_per_pair (label_id, artist_id) WHERE status='active'`.
  Leybl o'z artistlarini bitta kabinetdan boshqaradi; artistning ham o'z kabineti bor.
- **Egalik reliz/trek darajasida**: har bir reliz (albom) va trek o'z huquq egasini saqlaydi — artist yoki
  **aniq bitta leybl** (`owner_label_id`). Shuning uchun ko'p leybl holatida ham har relizni qaysi leybl
  chiqargani aniq; daromad (`royalty_statements`, `ledger_entries`) **reliz egasiga** tushadi.
- **Bayroqlar bog'lanish bo'yicha**: `canUpload` — artist **shu leybl** relizlarini o'zi yaratib/tahrirlay
  oladimi; `canViewRevenue` — artist **shu leybl** relizlari daromadini ko'radimi; `canEditProfile` — artist
  profilini o'zi tahrirlay oladimi (profil bitta, shuning uchun har qaysi faol bog'lanish `false` bo'lsa
  cheklanadi). Artist nomidagi (artist egalik qiladigan) relizlarni leybllar cheklamaydi.
- **Ruxsat tekshiruvi** markazlashgan: `apps/api/src/policy/policy.service.ts`. Leybl relizi bo'yicha amalda
  ruxsat **o'sha relizning egasi bo'lgan leybl** bog'lanishidan olinadi (`canContent`); leybl nomidan yangi
  reliz — `canActForLabel(user, artistId, labelId)`. Leybl a'zosi roli `viewer < manager < owner`; leybl a'zosi
  artistning o'z relizlari daromadini ko'rmaydi. Xodimlar — admin ruxsatlari bo'yicha (pastda RBAC).
  Ruxsat yo'q bo'lsa **404** (mavjudlikni oshkor qilmaydi). E2E test: `test/policy.e2e-spec.ts`.

### Rollar va admin vakolatlari (RBAC)

- `user_roles.role` (`Role` enum): `listener`, `artist`, `label_member`, `staff`. `staff` — faqat admin panelga
  kirish belgisi (2FA ixtiyoriy).
- Admin vakolatlari **faqat** `admin_roles` → `role_permissions` → `permissions` orqali
  (`admin_role_assignments`). Super admin — `admin_roles.grants_all = true` (seed: `super_admin`).
  Ruxsat kodlari — `packages/shared` `ADMIN_PERMISSIONS` (enums.ts; API, seed va admin UI uchun yagona ro'yxat); endpointlar `@RequirePermission('settings.manage')`.
- `PermissionService` ruxsatlarni Redis'da 30 s keshlaydi (JWT'ga yozilmaydi — olib tashlangan ruxsat token
  muddatini kutmaydi); tayinlash o'zgarsa `invalidate(userId)`.

---

## 2. Jadval guruhlari

### 2.1 Akkauntlar, autentifikatsiya, xavfsizlik

| Jadval | Vazifasi |
| --- | --- |
| `users` | Profil: `displayName`, `phone`/`email`/`username` (jonlilar orasida registrsiz unikal, email kichik harfda — CHECK), `locale` (`uz-Latn`, `uz-Cyrl`, `ru`, `en` — CHECK), `hideExplicit`, `status`, `historyClearedAt` ("yaqinda tinglangan" shu vaqtdan keyin), `deletedAt`, `tokenVersion` (JWT `tv` bilan solishtiriladi; blok, to'liq ban, o'chirishda oshadi — barcha access tokenlar darhol yaroqsiz, Redis kesh `user:tv:<id>`). Anonimlashtirish (`UsersService.anonymize`): telefon/email/username NULL, `auth_identities`, 2FA, push tokenlar o'chiriladi, sessiyalar bekor (Redis belgilari + `tokenVersion`) |
| `auth_identities` | Kirish usullari: phone, email (argon2id `passwordHash`), google, telegram. `@@unique([provider, providerUserId])`. Bitta userga bir nechta identity (bog'lash) |
| `sessions` | **Refresh token oilasi**: `refreshTokenHash` (sha256), `generation`, `transport` (bearer/cookie), `mfaVerifiedAt`, `reauthenticatedAt` (step-up), `impersonationId`, `revokedAt`/`revokeReason`. Eski token qayta ishlatilsa butun sessiya bekor |
| `devices` | O'rnatish ID (`X-Device-Id`), platforma, oxirgi IP; `blockedAt` — qurilmani bloklash |
| `user_roles` | `listener`, `artist`, `label_member`, `staff` (admin vakolatlari — AdminRole orqali) |
| `mfa_factors`, `mfa_recovery_codes` | TOTP (`secretEnc` shifrlangan, `lastUsedStep` — qayta ishlatishga qarshi), zaxira kodlar sha256 xesh |
| `otp_codes` | SMS kod HMAC xeshi, `purpose`, `userId` (bog'lash/step-up kodi shu foydalanuvchiga bog'langan — boshqa akkaunt ishlata olmaydi), `attempts`/`maxAttempts`, `expiresAt`, `consumedAt` |
| `sms_logs` | Har bir urinish: provayder, holat, maskalangan matn, javob, davomiylik |
| `user_bans` | To'liq yoki qisman (izoh, yuklash ...) blok, muddat, sabab |
| `data_requests` | Ma'lumotlarni eksport/o'chirish so'rovlari (GDPR/O'zR qonuni), holat va natija fayli (maxfiy bucket). Foydalanuvchi o'chirilsa so'rov qoladi (`user_id` SetNull) |
| `permissions`, `admin_roles`, `role_permissions`, `admin_role_assignments` | **Yagona admin vakolat manbai**: ruxsat to'plamlari (super_admin `grantsAll`, admin, moderator, katalog muharriri, moliya, support, marketing — `BUILTIN_ADMIN_ROLES` + `DEFAULT_ROLE_PERMISSIONS` (packages/shared), seed shu yerdan oladi) |
| `admin_login_history` | Admin kirishlari (IP, UA, natija, 2FA) |
| `ip_allowlist` | Admin panel uchun ruxsat etilgan CIDR (`inet`) |
| `impersonation_sessions` | Admin "foydalanuvchi nomidan ko'rish": kim, kimni, sabab, muddat, faqat o'qish bayrog'i; sessiya `impersonationId` bilan bog'lanadi |
| `approval_requests` | **To'rt ko'z** tamoyili: xavfli amal (payout, takedown, rol berish, sezgir sozlama) ikkinchi admin tasdig'ini kutadi. CHECK `approved_by_id <> requested_by_id`. Hozir ishlatiladi: `action_type = 'settings.update'`, `entity_id` = sozlama kaliti, `payload = {value}`, `expires_at` (72 soat); holatlar `pending → approved → executed/failed` yoki `rejected`/`expired`; `approved_by_id` — qaror qilgan admin (rad etganda ham) |

### 2.2 Katalog

| Jadval | Vazifasi |
| --- | --- |
| `artists` | Profil, `verifiedAt`, `isClaimable` (seed qilingan profilni haqiqiy artist egallashi uchun), statistik hisoblagichlar (denormalizatsiya) |
| `artist_members` | Artist kabinetiga kirish huquqi (owner/manager) — guruh a'zolari, menejer |
| `artist_events` | Konsertlar |
| `labels`, `label_members` | Leybl va uning xodimlari (owner/manager/viewer) |
| `label_artists` | Leybl ↔ artist bog'lanish va ruxsatlar; artist bir nechta leyblda bo'lishi mumkin, juftlikda bitta faol (yuqorida) |
| `label_invitations` | Leybl artistni yoki xodimni taklif qiladi (token xeshi, muddat) |
| `partner_applications` | artist.zornavo.com / leybl.zornavo.com arizalari: ochiq `summary` + shaxsiy maydonlar **shifrlangan** `payloadEnc` (zod `partnerApplicationPayloadSchema`, AAD = ariza id; `PartnerApplicationCrypto`); hujjatlar maxfiy bucket'da. Foydalanuvchi o'chirilsa ariza qoladi (SetNull) |
| `artist_profile_claims` | Mavjud profilni egallash so'rovi (dalillar, moderatsiya) |
| `genres`, `moods` | `nameI18n` JSON (4 til), rang, tartib |
| `albums`, `album_artists` | **Reliz** (`type`: album/single/ep/compilation) — moderatsiya va mavjudlik birligi: `upc` (jonlilar orasida unikal), `releaseDate`, `releaseAt` (rejali chiqish), `earlyAccessAt`, `status`, huquq egasi (artist yoki aniq leybl), takedown |
| `tracks`, `track_artists`, `track_credits`, `track_moods` | **Yozuv (recording)**: `isrc`, `explicit`, `durationMs`, `status`, `publishedAt`, `originalTrackId` (versiyalar: remix, akustik, live → asl yozuv), takedown |
| `release_tracks` | Reliz ↔ trek: `(album_id, track_id)` PK, `UNIQUE (album_id, disc_number, position)`. Bitta yozuv bir nechta relizda (singl + albom + to'plam) |
| `track_revisions`, `album_revisions` | E'lon qilingan kontent tahriri: `payload` (yangi metadata), yangi audio/muqova asset, `status` (draft → pending_review → approved → applied / rejected / superseded), `moderationItemId`. Tasdiqdan keyin qo'llanadi; eski audio asset o'chirilmaydi. Har ob'ektda bitta ochiq tahrir (partial unique). *Qoralama (draft, may change)* |
| `release_availability` | Hudud cheklovlari: albom **yoki** trek (CHECK), `mode` include/exclude, `territories CHAR(2)[]`, `startsAt`/`endsAt`. *Qoralama (draft, may change)* |
| `slug_redirects` | Eski slug → ob'ekt (`entityType`, `oldSlug` unikal) — slug o'zgarsa havolalar buzilmaydi |
| `track_rights_splits` | Huquq egalari orasida ulush (`shareBps`, `validFrom`/`validTo`). **Append-only**: o'zgartirish = eski oynani `valid_to` bilan yopish + yangi qator (trigger); `EXCLUDE USING gist` — bitta trek + ega uchun oynalar kesishmaydi. Ulushlar yig'indisi = 10000 royalti run'ida tekshiriladi. Split yo'q bo'lsa — `play_events` dagi huquq egasi snapshot'iga 100% |

Holat oqimi (`ContentStatus`): `draft → processing → in_review → scheduled/published`, `rejected`, `taken_down`.
Relizlar **avval moderatsiyadan o'tadi**, keyin chiqadi.

**Reliz qoidalari** (`apps/api/src/catalog/release.service.ts`):
- Trek statusi relizdan kelib chiqadi: reliz yuborilsa/tasdiqlansa/rad etilsa, unga kiruvchi (hali boshqa
  jonli relizda bo'lmagan) treklar ham shu statusga o'tadi. Boshqa relizda allaqachon e'lon qilingan trek
  statusini saqlaydi. Istisno — hech qaysi relizga kirmagan mustaqil singl-trek (o'zi moderatsiya birligi).
- ISRC global unikal **emas**: `tracks_isrc_live_uniq (isrc) WHERE deleted_at IS NULL AND status IN
  ('scheduled','published')`. Yuborishda to'qnashuv topilsa `moderation_items.auto_checks.isrcConflict`
  yoziladi (moderator hal qiladi), tasdiqda DB indeksi oxirgi himoya (409 `ISRC_CONFLICT`).
- E'lon qilingan trek: `CHECK (status <> 'published' OR duration_ms > 0)`.

### 2.3 Media

| Jadval | Vazifasi |
| --- | --- |
| `media_assets` | R2'dagi har bir fayl: `kind` (audio/image/video/document), `usage`, bucket/key, egasi (`ownerEntityType`, `ownerEntityId` — teskari havola), hajm, MIME, sha256, `status` (pending_upload → uploaded → processing → ready/failed, deleted), `parentId` (asl fayl → transkod variantlari: 96/160/320 kbps, HLS), `loudnessLufs`, `waveform`, `fingerprint`, `encryptionKeyId` |
| `media_encryption_keys` | HLS AES-128 kalitlari (`keyEnc` shifrlangan); `/media/keys/:id` faqat ruxsati borlarga |
| `audio_fingerprint_matches` | Dublikat/mualliflik huquqi tekshiruvi natijalari |
| `lyrics` | Oddiy matn va sinxron (LRC/so'z darajasida JSON), til, manba, moderatsiya. `(track_id, lower(language))` jonlilar orasida unikal |
| `videos`, `video_artists` | Klip/live/lyric video, sifatlar |
| `ringtones`, `ringtone_downloads` | Rington kesmalari |

### 2.4 Moderatsiya va huquqlar

| Jadval | Vazifasi |
| --- | --- |
| `moderation_items` | Navbat: polimorf maqsad (reliz, trek, tahrir, video, matn, izoh, artist profili ...), holat, tayinlangan moderator, SLA, `autoChecks` (ISRC to'qnashuvi, fingerprint). **Bitta maqsadda bitta ochiq element**: partial unique `(target_type, target_id) WHERE status IN ('pending','in_review','escalated','changes_requested')` |
| `moderation_decisions` | **Append-only**: har bir qaror (approve/reject/request_changes/takedown) va sabab kodlari |
| `moderation_reasons` | Sabablar katalogi (i18n) — seed |
| `reports` | Foydalanuvchi shikoyatlari |
| `copyright_claims`, `claim_disputes` | Mualliflik da'volari va e'tirozlar (DMCA-ga o'xshash jarayon); da'vo paytida `royalty_holds` yozuvi |
| `fraud_flags` | Shubhali tinglashlar (bot, takroriy, VPN fermalar): `excludeFromRoyalty` + davr — royalti hisobidan chiqariladi; bitta hodisaga flag bo'lsa `targetOccurredAt` (partitsiyalangan PK'ning ikkinchi qismi) saqlanadi |

### 2.5 Kutubxona

`track_likes`, `album_likes`, `playlist_likes`, `video_likes` — **alohida jadvallar** (polimorf `likes` emas):
FK yaxlitligi, kichik indekslar, "liked songs" tezkor.
`playlists` (`kind`: user/editorial/system, `visibility`, `shareToken` — havola orqali ulashish,
`editorialStatus` + `publishAt` — tahririyat pleylistlarini rejali chiqarish), `playlist_tracks` (`rank` —
lexorank, `COLLATE "C"`: qayta tartiblash bitta qatorni yangilaydi; CHECK `kind <> 'user' OR owner_user_id IS NOT NULL`),
`artist_follows`, `user_follows`, `downloads`
(offline: `keyVersion`, `licenseExpiresAt`, `lastValidatedAt` — premium tugasa bekor), `search_history`, `playback_state` (qurilmalar orasida davom ettirish),
`wrapped_reports` (yillik yakun). Pleylistni ulashish — `shareToken` (birgalikda tahrirlash yo'q).

"Yaqinda tinglangan" alohida jadval emas: `play_events (user_id, occurred_at)` indeksidan,
`users.history_cleared_at` dan keyingi hodisalar (foydalanuvchi tarixni tozalasa — vaqt belgisi qo'yiladi).

### 2.6 Ijtimoiy

`comments` (trek **yoki** video — CHECK `num_nonnulls(track_id, video_id) = 1`), `comment_likes`, `shares`,
`notifications` (o'qilmaganlar uchun partial indeks `(user_id, created_at DESC) WHERE read_at IS NULL`), `notification_deliveries` (kanal bo'yicha yetkazish), `push_tokens` (FCM/APNs),
`notification_preferences`, `push_campaigns` (admin: segment, rejali yuborish, statistika).

### 2.7 Tinglash hisobi va statistika

| Jadval | Vazifasi |
| --- | --- |
| `play_events` | **Har bir tinglash** (xom hodisa): trek, huquq egasi (o'sha paytdagi — keyin egasi o'zgarsa ham tarix to'g'ri), tinglangan ms, `counted` (≥ `min_play_seconds`), `skipped`, premium, platforma, IP, mamlakat/shahar, `fraudFlagged`. **Oylik partitsiyalangan**, FK yo'q. **Idempotent**: klient har hodisaga `client_event_id` (uuid) beradi, `UNIQUE (client_event_id, occurred_at)` — qayta yuborish dublikat yaratmaydi. `received_at` (server vaqti). Qabul oynasi: `occurred_at ∈ [now − 14 kun, now + 5 daq]` (`src/plays/play-window.ts`). Ikkilamchi indekslar faqat: `(user_id, occurred_at)`, `(track_id, occurred_at)`, BRIN `(occurred_at)` |
| `daily_track_stats`, `daily_artist_stats`, `daily_platform_stats` | Kunlik agregatlar (worker hisoblaydi): tinglashlar, noyob tinglovchilar, manba/mamlakat/platforma bo'yicha JSON. Kabinet grafiklari shulardan o'qiydi |
| `charts`, `chart_entries` | Kunlik/haftalik/oylik chartlar (janr, mamlakat bo'yicha) |

### 2.8 Shartnomalar

`contract_templates` → `contract_versions` (versiyalangan, `status`) → `contract_version_texts` (har til uchun
matn, sha256) → `contract_signatures`. Imzo usuli (`SignatureMethod`): `sms_otp` (hozir), `checkbox`,
`e_imzo` (keyin; ERI uchun `eimzoSignature`, `eimzoCertificate` maydonlari tayyor),
`manual_upload`. Imzo yozuvi **o'chirilmaydi** va faqat `superseded_at`, `revoked_at`, `revoke_reason`,
`pdf_*` o'zgarishi mumkin (trigger `zv_contract_signature_guard`). Matn xeshi (`textSha256`), IP, UA, qurilma, `otpCodeId`, imzolovchi telefoni saqlanadi —
dalil sifatida. Versiya `draft`dan chiqqach (published/retired) uning matnlari (`contract_version_texts`) va
mazmun ustunlari o'zgarmaydi, o'chirilmaydi, `draft`ga qaytmaydi (triggerlar `zv_contract_version_guard`,
`zv_contract_text_guard`) — imzodagi `textSha256` doim mavjud matnga mos. Imzolangan PDF'lar maxfiy bucket'da.

### 2.9 Obuna va to'lovlar

| Jadval | Vazifasi |
| --- | --- |
| `plans`, `plan_prices` | Tariflar (individual, duo, oila, talaba) va narxlar (oy/yil, trial). `features` JSON |
| `subscriptions`, `subscription_members`, `subscription_events` | Obuna holati (pending/trialing/active/past_due/paused/canceled/expired; grace — `subscription_grace_days` sozlamasi), oila a'zolari, holat tarixi. **Bitta faol Premium**: `subscriptions (user_id) WHERE status IN ('trialing','active','past_due')` va `subscription_members (user_id) WHERE status='active'` partial unique; **egasi ham har doim a'zo** (role=owner) sifatida yoziladi — shu bilan boshqa oilaga qo'shila olmaydi. `planPrice` RESTRICT |
| `payment_methods` | Saqlangan karta (Payme/Click/Uzum tokeni `providerTokenEnc` shifrlangan, faqat oxirgi 4 raqam va brend). Bitta default: `(user_id) WHERE is_default AND status='active'` |
| `payments`, `payment_events` | To'lov va provayder webhook hodisalari. `billingPeriodStart` + partial unique `(subscription_id, billing_period_start) WHERE status IN ('pending','processing','succeeded')` — bir davr ikki marta yechilmaydi |
| `payment_provider_transactions` | Payme/Click protokol holati: `providerTransactionId`, `state`, `reason`, create/perform/cancel vaqtlari, `merchantPrepareId` (Click). *Qoralama (draft, may change)* |
| `revenue_recognitions` | Daromadni tan olish: to'lov → Toshkent oylari bo'yicha bo'laklar (yillik tarif 12 oyga), asl valyuta, CBU kursi (`fxRate`), qaysi royalti kirimiga ishlatilgani. *Qoralama (draft, may change)* |
| `idempotency_keys` | API va webhook idempotentligi: kalit + so'rov xeshi + saqlangan javob, muddat |
| `refunds` | Qaytarishlar: `provider` + `UNIQUE (provider, provider_refund_id)` |
| `fiscal_receipts` | Soliq (OFD) cheklari: holat, fiskal belgi, QR |
| `promo_codes`, `promo_redemptions` | Promo-kodlar (KATTA harf — CHECK). Poygaga chidamli: `UNIQUE (promo_code_id, user_id, redemption_number)` (1..perUserLimit) + umumiy limit shartli `UPDATE … WHERE redeemed_count < max_redemptions`. Foydalanuvchi o'chirilsa yozuv qoladi (SetNull) |
| `student_verifications` | Talaba tarifi uchun tasdiq |

`BillingProvider` = `PAYMENT_PROVIDERS` (payme, click, uzum ...) + `app_store`, `google_play`, `promo`, `manual`.

### 2.10 Reklama

`advertisers`, `advertiser_members` (keyin adv.zornavo.com kabineti uchun), `ad_campaigns` (budjet, muddat,
targeting, chastota), `ad_creatives` (banner/video/audio, moderatsiya), `ad_impressions` va `ad_clicks`
(**oylik partitsiyalangan**), `daily_ad_stats`. Hozir reklamani admin qo'yadi.

### 2.11 Royalti va to'lovlar (san'atkor/leyblga)

| Jadval | Vazifasi |
| --- | --- |
*Qoralama (draft, may change)* — hisob servisi hali yozilmagan; qoidalar `src/royalty/royalty-rules.ts` da (unit test).

| Jadval | Vazifasi |
| --- | --- |
| `royalty_periods` | Oylik davr (**Asia/Tashkent kalendar oyi**, valyuta faqat `UZS` — CHECK), holat (open → calculating → calculated → approved → closed), `approvedRunId` (yakuniy run), `closedAt` |
| `royalty_revenue_inputs` | Davr kirimlari (obuna, reklama, boshqa, tuzatish): `originalCurrency`, `originalAmountMinor`, `fxRate`; obuna kirimi `revenue_recognitions` bo'laklaridan. Davr RESTRICT |
| `royalty_calculation_runs` | **Qayta takrorlanadigan hisob**: har hisoblash — yangi run (`runNumber`), `configSnapshot` (`platformShareBps`, `minPlaySeconds`, `fraudRulesVersion`), `inputsHash` (kirimlar + hold'lar + split'lar + max `received_at`), hovuz, maxraj, qoldiq |
| `royalty_track_totals` | Run × trek: `countedPlays`, `heldPlays`, `excludedPlays`, summa. Append-only |
| `royalty_holds` | Royalti to'xtatish (`trackId`, `validFrom`/`validTo`, sabab, `claimId`) — eski `tracks.royaltyHold` o'rniga. Hal bo'lganda `resolution` released/forfeited |
| `royalty_statements`, `royalty_statement_lines` | Run bo'yicha hisobot: `UNIQUE NULLS NOT DISTINCT (run_id, holder_type, artist_id, label_id)`; qatorlar trek × split: `UNIQUE NULLS NOT DISTINCT (statement_id, track_id, split_id)`; `amountMinor` (to'lanadigan) + `heldAmountMinor` (escrow) |
| `ledger_entries` | **Append-only daftar** (pastda) |
| `payout_accounts` | Bank/karta rekvizitlari (`detailsEnc` shifrlangan). Bitta default: `(holder_type, coalesce(artist_id, label_id)) WHERE is_default AND deleted_at IS NULL` |
| `payout_requests`, `payouts` | Pul yechish so'rovi (min summa — `payout_min_amount_minor`), to'rt ko'z (CHECK `reviewed_by_id <> requested_by_user_id`), bajarilgan to'lov |

**Ledger** (`ledger_entries`, append-only trigger, valyuta `UZS`): FK'lar `statement_id → royalty_statements`,
`payout_request_id`, `payout_id`, `royalty_hold_id` — hammasi RESTRICT. Turlar va oqim:

| Tur | Ishora | Qachon |
| --- | --- | --- |
| `royalty` | + | Tasdiqlangan statement (bitta statement — bitta yozuv: partial unique `(statement_id) WHERE type='royalty'`) |
| `royalty_hold` | + (held balans) | Statement'ning escrow qismi (hold bo'yicha) |
| `royalty_release` / `royalty_hold_forfeit` | escrow → available / escrow'dan chiqim | Hold hal bo'lganda |
| `payout_hold` | − | To'lov so'rovi yaratilganda (balans bron qilinadi) |
| `payout_hold_reversal` | + | So'rov rad etilsa/xato bo'lsa, yoki to'lov bajarilganda (keyin `payout` −) |
| `payout`, `payout_reversal`, `fee`, `tax_withholding`, `adjustment` | ± | To'lov va tuzatishlar |

Partial unique: `(payout_id, type) WHERE payout_id IS NOT NULL`, `(payout_request_id, type) WHERE payout_request_id IS NOT NULL`
— bitta so'rov/to'lov bo'yicha har tur bir marta (qayta ishlash dublikat yaratmaydi).

### 2.12 Kontent boshqaruvi (admin)

`home_layout_sections` (bosh sahifa bloklari: tur, manba, tartib, til/platforma targeting, rejali ko'rsatish),
`featured_items` (premyeralar, bannerlar, "tavsiya etilgan" — `startsAt`/`endsAt` jadvali), `cms_pages` +
`cms_page_contents` (har til uchun sahifa: shartlar, FAQ), `translation_overrides` (UI tarjimalarini
deploy'siz o'zgartirish), `app_versions` (minimal/so'nggi mobil versiya — majburiy yangilash).

### 2.13 Admin operatsiyalari

`support_tickets` + `ticket_messages` (murojaatlar: kategoriya, prioritet, tayinlash, ichki izohlar),
`bulk_import_jobs` + `bulk_import_rows` (CSV/DDEX katalog importi, qator bo'yicha xato), `entity_changes`
(metadata o'zgarishlari tarixi: kim, qachon, `diff` — **redaksiya qilingan**, `AuditService.recordChange`; DELETE taqiqlangan), `entity_merges`
(dublikat artist/albom/trekni birlashtirish jurnali — qaytarish uchun).

### 2.14 Tizim

`settings` (kalit → JSON qiymat; registr `apps/api/src/settings/settings.registry.ts`, `isPublic` — mijozlarga
ochiq; texnik ishlar rejimi `maintenance_mode` shu yerda; sezgir kalitlar — `FOUR_EYES_SETTING_KEYS`, faqat
`approval_requests` orqali o'zgaradi; `sms_daily_budget = 0` — SMS umuman yuborilmaydi), `feature_flags` (rollout 0–100 — CHECK, targeting
JSON: rol, platforma, versiya, user ID), `audit_logs` (**append-only**: aktyor, amal, obyekt, IP, UA,
requestId, oldin/keyin). `before`/`after`/`meta` va `entity_changes.diff` faqat ID'lar va maskalangan qiymatlar:
`src/audit/redact.ts` (`redactAuditPayload`) sirlarni (parol, token, OTP, `...Enc`, karta/hisob, PINFL/STIR,
xom payload) olib tashlaydi, telefon/emailni maskalaydi, ism/manzil/IP'ni `[redacted]` qiladi (unit test).

---

## 3. Royalti hisobi (pro-rata, Spotify modeli) — *qoralama (draft, may change)*

Hisob xom `play_events` dan (agregatlardan emas) — qayta hisoblash va audit mumkin bo'lishi uchun. Har hisoblash
— `royalty_calculation_runs` qatori; bir xil `inputsHash` va `configSnapshot` bilan qayta ishga tushirilsa natija
bir xil. Davrda faqat bitta run tasdiqlanadi (`royalty_periods.approved_run_id`).

```
Davr             Asia/Tashkent kalendar oyi [oy boshi 00:00 +05, keyingi oy boshi)
Sof daromad      N = Σ(royalty_revenue_inputs.gross − fees − taxes)      -- UZS; asl valyuta va fx_rate saqlanadi
Hovuz            P = N − ⌊N × platform_share_bps / 10000⌋                -- config_snapshot'dan
Alohida ulush    platform_share_rates (artist/leybl, oydan): egasining N dagi qismidan o'z foizi; farq platforma ulushidan
Standart ulush   platform_share_standards (oylik tarix): shu oyda amaldagi foiz, bo'sh bo'lsa — `platform_share_bps` sozlamasi
Ulush oshishi    faqat e'lon kunidan keyin kamida platform_share_notice_days (≥ 30) kun o'tib boshlanadigan oydan;
                 ungacha avvalgi (yoki avval e'lon qilingan) foiz saqlanadi. Kamayish — joriy oydan. O'tgan oylar o'zgarmaydi.
                 Xabar: `royalty-share-notices` (worker, 5 daqiqada) → egalarga `system` turidagi bildirishnoma (o'chirib bo'lmaydi)
Hisoblanadigan:  counted = true AND fraud_flagged = false AND fraud_flags(exclude) ga tushmaydi
Held:            hisoblanadigan VA royalty_holds oynasida              -- maxrajda BOR, summasi escrow'da
Excluded:        qolganlari                                            -- maxrajda YO'Q
Maxraj T = counted + held
Trek t           A_t = ⌊P × (counted_t + held_t) / T⌋
To'lovchi        ijro vaqtida amal qilgan track_rights_splits (yig'indi 10000 — run'da tekshiriladi);
                 split bo'lmasa — play_events.rights_holder_* snapshot'i (100%)
Huquq egasi h    A_h = Σ_t ⌊A_t × share_bps(t,h) / 10000⌋; held qismi heldAmountMinor
Qoldiq           P − Σ A_h → royalty_calculation_runs.rounding_remainder_minor
```

- **Kechikkan hodisalar**: `received_at` davr yopilgan vaqtdan (`closed_at`) keyin bo'lsa, hodisa yopilgan
  davrga emas, **keyingi ochiq davr run'iga** tuzatma sifatida kiradi (`attributePlay()`), yopilgan
  hisobotlar o'zgarmaydi. Qabul oynasi 14 kun bo'lgani uchun kechikish chegaralangan.
- Tasdiqlangan statement → `ledger_entries` (`royalty` + kerak bo'lsa `royalty_hold`). Daftar o'zgarmaydi;
  xato faqat teskari yozuv (`adjustment`) bilan tuzatiladi.
- Hammasi butun sonlarda (BigInt), qoldiq yo'qolmaydi.

---

## 4. Partitsiyalash

`play_events`, `ad_impressions`, `ad_clicks` — `PARTITION BY RANGE (occurred_at)`, oylik, **UTC oy chegaralari**
(`2026-12-01 00:00:00+00` … `2027-01-01 00:00:00+00`): `play_events_2026_12`, ... **Default bo'lim yo'q** —
oraliqdan tashqari vaqt INSERT xatosi beradi; ilova oldindan rad etadi (`play-window.ts`).

- PK `(id, occurred_at)` — PostgreSQL partitsiyalangan jadvalda PK partitsiya kalitini o'z ichiga olishi shart.
  Shuning uchun bu jadvallarga FK qo'yilmagan (fraud_flags hodisaga `targetId` + `targetOccurredAt` bilan ishora qiladi).
- Funksiyalar (migratsiyada): `zv_create_monthly_partition(parent, month_start)` va
  `zv_ensure_monthly_partitions(parent, months_back, months_ahead)` — idempotent, UTC.
- **Partitsiya yaratish DDL — faqat migrator roli bilan** (`zornavo_migrator`), ilova roli (`zornavo_app`) bilan
  emas. `apps/api/scripts/migrate.sh` har deploy'da `prisma migrate deploy` dan keyin
  `prisma/sql/ensure-partitions.sql` ni bajaradi (1 oy orqaga, **12 oy oldinga**). Bundan tashqari oyiga bir marta
  shu skriptni migrator ulanishi bilan ishga tushiruvchi cron/job kerak.
- Eski partitsiyalar: 13+ oydan keyin `DETACH` → arxiv (R2, Parquet) → `DROP`. Agregatlar va royalti
  hisobotlari saqlanib qoladi.

## 5. Yaxlitlik: CHECK, triggerlar, indekslar

- **CHECK**: huquq egasi (yuqorida, + royalti/to'lov jadvallarida `holder_type`), `share_bps` 1..10000, oynalar
  (`valid_to > valid_from`), pul ≥ 0, izoh maqsadi, `users.locale`, email kichik harf, slug kichik harf, ISRC formati,
  e'lon qilingan trek `duration_ms > 0`, `release_tracks` pozitsiyalari ≥ 1, `release_availability` aniq bitta
  maqsad, foydalanuvchi pleylistida egasi bor, to'rt ko'z (approval, payout), royalti valyutasi `UZS`, `fx_rate > 0`,
  promo kod katta harf, feature flag rollout 0..100.
- **Append-only** (`zv_forbid_modification`): `audit_logs`, `ledger_entries`, `moderation_decisions`,
  `royalty_track_totals` (UPDATE va DELETE taqiqlangan), `entity_changes` (DELETE taqiqlangan).
  `track_rights_splits` — o'z triggeri (`zv_split_append_only`): faqat `valid_to` NULL → qiymat, DELETE yo'q.
  `contract_signatures` — o'chirish yo'q, faqat ruxsat etilgan ustunlar. `contract_versions` / `contract_version_texts`
  — draft'dan keyin o'zgarmaydi. (`TRUNCATE` triggerlarni chetlab o'tadi — faqat testlar uchun.)
- **EXCLUDE** (`btree_gist`): `track_rights_splits_no_overlap` — `(track_id, coalesce(artist_id,label_id),
  tstzrange(valid_from, valid_to))` kesishmaydi.
- **Partial/ifodali unikal** (Prisma'da ko'rinmaydi, mos oddiy `@@index` bor): `users` phone/email/username,
  slug'lar, `albums.upc`, `lyrics (track_id, lower(language))`, ISRC (jonli), ochiq moderatsiya elementi, ochiq
  tahrir, `label_artists (label_id, artist_id)` faol, faol obuna/a'zolik, obuna davri to'lovi, default karta va
  payout hisobi, ledger (yuqorida).
- **`NULLS NOT DISTINCT`**: `royalty_statements`, `royalty_statement_lines`, `charts`.
- **Indekslar**: har bir FK (birinchi ustun sifatida); ro'yxat so'rovlari (`(status, createdAt)`,
  `(userId, createdAt)`); `play_events` — faqat yuqoridagi uchtasi (yozish tezligi uchun).

## 5a. Saqlash muddatlari (retention) — worker vazifalari

| Ma'lumot | Muddat | Amal |
| --- | --- | --- |
| `otp_codes` | 7 kun | O'chirish |
| `sms_logs` | 90 kun | O'chirish (matn allaqachon maskalangan) |
| `payments.raw_payload`, `payment_events.payload`, `refunds.raw_payload`, `fiscal_receipts.raw_payload` | 1 yil | `NULL`/`{}` ga almashtirish (summalar va holat qoladi) |
| `notifications` | 90 kun | O'chirish (o'qilgan/o'qilmagan) |
| `idempotency_keys` | `expires_at` | O'chirish |
| `play_events` | 13 oy jonli | Partitsiyani arxivlash (yuqorida) |
| KYC hujjatlari, shartnoma PDF'lari, ma'lumot eksportlari | Huquqiy muddat | Faqat maxfiy bucket (`S3_BUCKET_PRIVATE_LOCAL`, alohida endpoint), CDN orqali berilmaydi |

## 6. Ulanishlar (prod)

- Ilova: `DATABASE_URL` — PgBouncer **transaction** pool (`?connection_limit=10`, `pgbouncer=true` **siz**).
  Prisma prepared statement'lari PgBouncer ≥1.21 `max_prepared_statements` orqali ishlaydi (PG CPU ~2× kam;
  `search_path` `ignore_startup_parameters` da). Ilova LISTEN/NOTIFY, advisory lock, sessiya o'zgaruvchilarini
  ishlatmaydi (sozlamalar keshi Redis pub/sub orqali).
- Migratsiya: `MIGRATE_DATABASE_URL` — PgBouncer **session** pool (`zornavo_migrate`), `zornavo_migrator` roli.
  `scripts/migrate.sh` PgBouncer'ga (port 6432 / host `pgbouncer` / `PGBOUNCER_HOST`) qaragan URL'ni faqat
  session pool bazasi (`MIGRATE_POOL_DBS`, standart `zornavo_migrate`) bo'lsa qabul qiladi; production'da
  `MIGRATE_DATABASE_URL` majburiy; eski `pgbouncer=true` URL ham rad etiladi.
- `pg_trgm` va `btree_gist` kengaytmalari birinchi migratsiyada yaratiladi — migrator roli bunga huquqli bo'lishi
  yoki kengaytmalar oldindan o'rnatilgan bo'lishi kerak.

## 7. Spetsifikatsiyadan chetlanishlar

- `likes` o'rniga 4 ta alohida like jadvali (FK, tezlik).
- `play_history` jadvali yo'q: "yaqinda tinglangan" `play_events` dan + `users.history_cleared_at`.
- Admin vakolatlari `Role` enumida emas (`moderator/admin/super_admin` olib tashlandi) — faqat AdminRole + Permission.
- Refresh tokenlar alohida jadvalda emas: `sessions` qatori = token oilasi (`generation` bilan rotatsiya,
  qayta ishlatilsa oila bekor).
- `users.locale` enum emas, `VARCHAR` + CHECK (yangi til qo'shish oson).
