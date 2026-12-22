# Zornavo API — yuk sinovi (load testing)

Maqsad (mahsulot talabi): 100k ro'yxatdan o'tgan foydalanuvchi, **≥3000 so'rov/s** aralash (o'qishga og'ir) trafik,
issiq o'qishlarda **p95 < 300 ms**, xatolar **< 0.5%**.

Qisqa xulosa:

- Tuzatishlardan oldin bitta API instansiyasi (2 vCPU) **30 rps ni ham ko'tarolmasdi** (p50 4.6 s). Asosiy sabab PostgreSQL
  edi: so'rov boshiga 40–90 ms PG CPU sarflanardi (qidiruv ketma-ket skanerlari, keshlanmagan mashhurlik agregatlari,
  kesh "stampede"si).
- Tuzatishlardan keyin bitta instansiya **100 rps** da barcha maqsadlarni bajaradi (p95 157 ms, 0.017% xato). PgBouncer
  orqali prepared statement'lar yoqilsa (pastdagi 1-tavsiya) — **150 rps** (p95 176 ms, 0.011% xato).
  Sinish nuqtasi ~170–180 rps/instansiya.
- **3000 rps bitta mashinada sinalmadi** (sinov mashinasi 4 vCPU edi va boshqa ishlar bilan bo'lishilgan). Taxminiy
  hisob (pastda, farazlari bilan): ~20 ta API instansiyasi (≈40 vCPU), PostgreSQL uchun ~8 vCPU, PgBouncer bir nechta
  jarayon. Bu raqamlar o'lchangan CPU narxidan olingan ekstrapolyatsiya, 3000 rps da o'tkazilgan sinov emas.

---

## 1. Qanday ishga tushiriladi

Hammasi `infra/load/` papkasida. Natijalar va tokenlar `infra/load/data/` va `infra/load/results/` ga yoziladi (gitignore).

```bash
# 0) Alohida PostgreSQL bazasi (nomi albatta *_load bilan tugashi kerak — seed boshqa bazada ishlamaydi)
createdb zornavo_load

# 1) API build (seed chartlar, tavsiyalar va tokenlar uchun API kodidan foydalanadi)
pnpm --filter @zornavo/shared build && (cd apps/api && npx prisma generate && npx tsc -p tsconfig.build.json)

# 2) API env fayli: NODE_ENV=production, haqiqiy JWT_ACCESS_SECRET va h.k. Uning qiymatlari API bilan
#    BIR XIL bo'lishi shart (tokenlar shu kalit bilan imzolanadi). Muhim qatorlar:
#      DATABASE_URL='postgresql://…@127.0.0.1:6432/zornavo_load?schema=public&connection_limit=10'
#      TRUST_PROXY=true  TRUSTED_PROXY_CIDRS=127.0.0.1/32   # k6 = ishonchli proksi (pastga qarang)
#      MEILI_URL=…  MEILI_MASTER_KEY=…                       # prod'dagidek Meilisearch
set -a; . ./load-api.env; set +a

# 3) Seed (~17 daqiqa, 4.8 GB): migratsiyalar → seed.sql → chartlar → 20k token → tavsiya qo'shnilari
LOAD_DATABASE_URL="postgresql://…/zornavo_load" sh infra/load/seed/seed.sh 1 20000
(cd apps/api && node dist/cli/discovery-cli.js reindex)      # Meilisearch indeksi (bo'lsa)

# 4) API instansiyalari (production rejimi, node dist/main.js)
ENV_FILE=./load-api.env INSTANCES=1 CPUS="0,1" sh infra/load/api-cluster.sh start   # → BASE_URL=…

# 5) k6
cd infra/load/k6
k6 run -e PROFILE=smoke  -e BASE_URL=http://127.0.0.1:57461 zornavo.js
k6 run -e PROFILE=load   -e RATE=100 -e DURATION=60s -e BASE_URL=… zornavo.js
k6 run -e PROFILE=stress -e RATE=150 -e STEP=30s     -e BASE_URL=… zornavo.js   # 0.25×…2× RATE
k6 run -e PROFILE=spike  -e RATE=150                 -e BASE_URL=… zornavo.js   # 0.3× → 1× → 0.3×
k6 run -e PROFILE=soak   -e RATE=100 -e DURATION=30m -e BASE_URL=… zornavo.js
#   SUMMARY_JSON=fayl.json — to'liq natija; SEARCH_WEIGHT=0 — qidiruvsiz; ANON_SHARE=0.6 — anonim ulushi.

ENV_FILE=./load-api.env sh infra/load/api-cluster.sh stop
```

Tokenlar muddati `JWT_ACCESS_TTL`. Uzoq sinovdan oldin yangilang: `node infra/load/seed/tokens.cjs 20000`.

### Xavfsizlik bo'yicha qarorlar (hech narsa zaiflashtirilmagan)

- **Auth:** tokenlarni `infra/load/seed/tokens.cjs` API'ning haqiqiy `TokenService`i bilan, haqiqiy sessiyalar
  (`sessions` jadvali) uchun imzolaydi. Guard, revocation va `tokenVersion` tekshiruvlari ishlab turadi.
- **Rate limit:** chetlab o'tish mexanizmi qo'shilmagan. API prod'dagidek `TRUST_PROXY=true`,
  `TRUSTED_PROXY_CIDRS=127.0.0.1/32` bilan ishlaydi. k6 shu ishonchli proksi rolini o'ynaydi va har "klient" uchun
  `CF-Connecting-IP` beradi: anonimlarga 1M ta 10.x manzil, tinglovchilarga foydalanuvchi boshiga bitta barqaror IP.
  Bu Traefik/Cloudflare ortidagi haqiqiy trafikka mos keladi. Bitta IP minutiga 120 dan ortiq so'rov yuborsa 429 oladi:
  bu kutilgan javob, bu sinovda deyarli uchramadi.
- **Seed himoyasi:** `seed.sql` (DO blok), `seed.sh` va `tokens.cjs` baza nomi `_load` bilan tugamasa ishlamaydi.

## 2. Ma'lumotlar to'plami (`infra/load/seed/seed.sql`, `scale=1`)

Ma'lumotlar `generate_series` + `INSERT … SELECT` bilan yaratiladi (COPY o'rniga). Natija deterministik:
ID = `md5(prefix||n)` UUIDv4 ko'rinishida (`uid('t', 42)`). Xuddi shu formula `ids.cjs` (Node) va `k6/lib/data.js`
da ham bor, shuning uchun k6 bazaga so'rov yubormasdan mavjud ID'larni biladi.

| Obyekt | Soni | Izoh |
| --- | --- | --- |
| Foydalanuvchilar | 100 000 | 15% premium, 5% `hide_explicit`; 20 000 sessiya + token |
| Artistlar | 20 000 | ism takrorlari bor (qidiruv uchun), 2000 tasi tasdiqlangan |
| Albomlar | 50 000 | 2 yillik reliz tarixi, yaqindagilar ko'proq; ~1% olib tashlangan |
| Treklar | 200 000 | albom boshiga 4 ta, HLS variantlari (128/256), 8% explicit, 15% featuring, ~0.5% draft |
| Tinglashlar (`play_events`) | 5 000 000 | 60 kun, oylik partitsiyalar; foydalanuvchi ^1.5, trek ^3 darajali taqsimot |
| `daily_track_stats` / `daily_artist_stats` | ~3.2M / … | tinglashlardan agregat |
| Layklar | 2 000 000 | foydalanuvchi boshiga 20 ta |
| Obunalar (artist) | 1 000 000 | foydalanuvchi boshiga 10 ta |
| Pleylistlar | 150 000 foydalanuvchi + 200 tahririy | har birida 20 / 50 trek, 70% ommaviy |
| Chartlar, tavsiyalar | kunlik/haftalik/oylik; 38k trek / 19k artist qo'shni to'plami | API CLI orqali (14 kunlik oyna) |

## 3. Trafik modeli (`infra/load/k6/`)

Open model (arrival-rate): so'rovlar tezligi berilgan rps, server sekinlashsa ham kamaymaydi. Trafikning 60% anonim,
40% kirgan tinglovchi (`ANON_SHARE`). Mashhurlik darajali taqsimotda: trek ^3, albom ^2, artist ^1.5. Shuning uchun
"issiq" kalitlar bilan bir qatorda uzun dum (long tail) ham bor.

| Guruh (chegara) | Marshrutlar (og'irlik) |
| --- | --- |
| `hot` (p95 < 300 ms) | anonim: `/home` 18, `/tracks/:id` 18, `/albums/:id` 12, `/artists/:id` 12, `/charts/daily` 6, `/charts` 3, tahririy `/playlists/:id` 6, top-tracks 3, `/genres` 3, `/collections` 3; tinglovchi: `/home` 14, track/album/artist 10/8/8, `/me` 5, `/me/likes/tracks` 5, `/me/playlists` 4, `/me/history` 3, `/player/entitlements` 3, ommaviy foydalanuvchi pleylisti 4 |
| `stream` (p95 < 300 ms) | `GET /tracks/:id/stream` 16 (imzolangan HLS URL; explicit bo'lmagan treklar) |
| `write` (p95 < 500 ms) | `POST /plays` 12 (1–5 hodisa paketi), `PUT/DELETE /me/likes/tracks/:id` 4/2, `POST /playlists/:id/tracks` 2 |
| `search` (p95 < 500 ms) | `/search` 8, `/search/suggest` 8 (anonim), `/search` 3 (tinglovchi). 2000+ xil so'rov, 2–5 harfli prefikslar |

Umumiy chegaralar: `http_req_failed < 0.5%` va `dropped_iterations` (k6 berilgan tezlikni ushlab turolmasa ham sinov
yiqiladi). Hisobotda marshrut bo'yicha rps, p50/p95/p99 va xato % ko'rsatiladi (`lib/summary.js`).

`POST /playlists/:id/tracks` tinglovchining o'z pleylistiga (`uid('pl', n)` egasi `uid('u', n)`) yoziladi.

## 4. Natijalar

**Sharoit.** Bitta 4 vCPU VM. API (`node dist/main.js`, NODE_ENV=production) `taskset` bilan 0–1 yadrolarga
bog'langan. PostgreSQL 16, PgBouncer 1.22 (transaction), Redis, Meilisearch 1.60 va k6 2–3 yadrolarda ishlagan.
VM boshqa ishlar bilan bo'lishilgan edi (load average 3–16). Shuning uchun quyidagilar e'tiborga olinsin:

- Yakuniy raqamlar nisbatan tinch paytda (load avg 2–6) olingan.
- Shovqinli paytda latentlik bir necha barobar yomonlashardi.
- Ishonchliroq ko'rsatkich — **so'rov boshiga CPU narxi**: jarayonning `/proc` dagi CPU vaqti ÷ so'rovlar soni.

Instansiya prod'dagidek: 2 vCPU, `connection_limit=10`, PgBouncer `default_pool_size=40`.

### 4.1. Oldin / keyin (aralash trafik, 1 instansiya, 60 s)

| Sinov | So'ralgan → bajarilgan rps | p50 | p95 | p99 | Xato | API CPU ms/so'rov | PG CPU ms/so'rov |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Oldin** (merge `6d1aebf`, yangi indekslarsiz) | 30 → 19 | 4 596 ms | 31 607 ms | 60 000 ms | 3.2% | 25.0 | **89.5** (PG 1.73 yadro, to'yingan) |
| **Oldin** | 100 → 44 | 10 100 ms | 59 968 ms | 60 005 ms | **58.8%** | 10.5 | 41.0 |
| Oldin, Meilisearch'siz (DB qidiruv) | 200 → … | 10 s | — | — | 92.6% | — | Prisma pool timeout |
| **Keyin** (`pgbouncer=true`, hozirgi prod URL) | 100 → 100 | 51 ms | **157 ms** | 259 ms | **0.017%** | 9.6 | 4.6 |
| Keyin (`pgbouncer=true`) | 130 → 103 | 3.2 s | 17.9 s | 27.7 s | 0.47% | 10.1 | 4.6 |
| **Keyin + prepared statements** (1-tavsiya) | 120 → 120 | 34 ms | 122 ms | 190 ms | 0.014% | 8.5 | 2.2 |
| **Keyin + prepared statements** | **150 → 150** | 29 ms | **176 ms** | 340 ms | **0.011%** | 8.5 | 2.6 |
| Keyin + prepared statements | 180 → 180 | 38 ms | 356 ms | 610 ms | 0.019% | 7.9 | 2.0 |
| Spike 45 → 150 → 45 rps (prepared) | o'rtacha 89 | 20 ms | 89 ms | 204 ms | 0.028% | 9.5 | 2.3 |
| Soak 100 rps, 6 daqiqa (prepared) | 100 → 100 | 15 ms | 50 ms | 83 ms | 0.011% | 9.1 | 2.3 (RSS 4- va 6-daqiqada 459 MB — o'sish yo'q) |

Guruhlar bo'yicha (keyin, 150 rps, prepared): hot p95 173 ms, stream 165 ms, write 237 ms, search 174 ms.

### 4.2. Alohida marshrut narxi (1 instansiya, bitta URL takrorlanadi, API jarayoni CPU ms/so'rov)

| Marshrut | Oldin | Keyin |
| --- | --- | --- |
| `GET /search?q=sevgi` | 23.6 ms CPU, p50 2.6 s @100 rps (DB fallback'da 2.6 s bitta so'rov) | 2.8 ms, p50 2.6 ms |
| `GET /search/suggest?q=se` | 25.1 ms, p50 3.3 s (DB'da 8 s gacha) | 2.3 ms, p50 2.5 ms |
| tahririy `GET /playlists/:id` (50 trek) | 13.4 ms, p50 1.3 s | 5.3 ms, p50 7 ms |
| `GET /me/playlists` | 7.2 ms, p50 2.4 s (har so'rovda 105k qator skaner) | 8.5 ms, p50 15 ms |
| `GET /tracks/:id`, `/albums/:id`, `/artists/:id` (keshda) | 8–12 Prisma so'rovi | 1.2–1.3 ms |
| `GET /home` (anonim) / `/charts/daily` | cold: 0.85 s, "stampede" | 1.9 ms |
| `GET /home` (kirgan) | ~1 s (har safar "Siz uchun" hisoblanadi) | 6.4 ms |
| `GET /tracks/:id/stream` | 3 ta foydalanuvchi so'rovi | 6.5 ms, p50 13 ms |
| `GET /genres` (freymvork tagi) | — | 1.3 ms |

## 5. Topilgan va tuzatilgan muammolar

| # | Muammo (qanday topildi) | Tuzatish |
| --- | --- | --- |
| 1 | **DB qidiruv** `ILIKE '%q%'`/`similarity` ni `translate(lower(col))` ifodasi ustida ishlatardi, mavjud trgm indekslari esa ustunning o'zida edi. Natijada 200k trekda seq scan: 2–8 s va so'rov boshiga 4 ulanish. Bir nechta qidiruv butun Prisma pulini egallab, boshqa marshrutlar ham timeout bo'lardi (pg_stat_statements, Prisma "Timed out fetching a new connection"). | Ifodali GIN trgm indekslari (migratsiya). So'rovlar indeksga mos qayta yozildi: `ILIKE` + `<%` word similarity, 3 harfdan qisqa so'rovga `LIKE 'q%'`. Artist mosligi CTE orqali. 4 so'rov bitta ulanishda ketma-ket. **Bulkhead**: bir vaqtda ko'pi bilan `SEARCH_DB_MAX_CONCURRENCY` (3) DB qidiruv, navbat 3 s dan oshsa `503 SEARCH_BUSY` + `Retry-After`. |
| 2 | **Qidiruv javobi** har safar ID'lardan kartochkalarga qayta yig'ilardi (Meili bilan ham ~20 ms CPU). | Javobning shaxsiy bo'lmagan qismi 60 s keshlanadi (kalit: so'rov, tur, til, mamlakat, explicit filtri). `liked` har so'rovda alohida qo'yiladi. |
| 3 | **Kesh "stampede"**: sovuq kalitni (bosh sahifa, chartlar) bir vaqtda o'nlab so'rov hisoblardi. Har biri ~1.6–3.3 s lik mashhurlik agregati. | `DiscoveryCacheService.wrap` endi single-flight: bir jarayonda bir kalit faqat bir marta hisoblanadi. |
| 4 | **Mashhurlik** (`popularTracks`): kirgan foydalanuvchining "Siz uchun" zaxirasi uchun har safar `daily_track_stats` dan 28 kunlik agregat (3.3 s). | ID ro'yxatlari 10 daqiqa keshlanadi, istisnolar JS'da filtrlanadi. Janr/kayfiyat/artist filtrli variant korrelyatsiyalangan subquery bilan ishlaydi (hash-agg o'rniga). |
| 5 | **"Yangi relizlar"**: 50k albomda to'liq skaner + saralash, 425 ms. | Partial indeks `albums_published_release_date_idx`: 0.1 ms. |
| 6 | **Trek/albom/artist sahifalari** keshsiz edi: har biri 8–12 Prisma so'rovi. | Shaxsiy bo'lmagan qism 30 s keshlanadi, `liked` alohida. TTL ataylab qisqa: `catalog` tegi hech qayerda invalidatsiya qilinmaydi, shuning uchun takedown boshqalarga 30 s gacha kechikib ko'rinadi. Ijro (`/stream`) har doim keshsiz tekshiriladi. |
| 7 | **"Siz uchun"** har bosh sahifada qayta hisoblanardi (10+ so'rov). | Foydalanuvchi boshiga 5 daqiqa kesh, `liked` alohida. |
| 8 | **Pleylist sahifasi**: 50 trek = 6 so'rov + og'ir serializatsiya. **`/me/playlists`**: `OR(owner, likes some)` sabab har so'rovda barcha ommaviy pleylistlar (105k) EXISTS bilan tekshirilardi, 50 ms. | Egasi bo'lmaganlar uchun sahifa 30 s keshlanadi. Tahrirdan keyin `playlist:<id>` tegi orqali darhol eskiradi; egasi har doim yangi holatni ko'radi. Obunalar avval alohida olinadi (`id IN (...)`). |
| 9 | **Like/obuna** interaktiv tranzaksiyada edi (2–3 aylanma yo'l JS orqali). Mashhur trek qatori JS kechikishi davomida qulflangan bo'lib, ulanishlar "idle in transaction" holatda pulni to'ldirardi. Like'larning ~90% i yuk ostida xato edi. | Bitta atomar SQL: `WITH c AS (INSERT … ON CONFLICT DO NOTHING RETURNING 1) UPDATE … RETURNING`. Natija avvalgidek. |
| 10 | **`POST /plays`**: har trek uchun alohida `UPDATE tracks SET play_count` (+ `updated_at`). | Bitta `UPDATE … FROM unnest()` (ID tartibida, deadlock yo'q). |
| 11 | **Stream**: foydalanuvchi qatori 3 marta o'qilardi (preferences, isPremium, maxQuality). | Bir marta o'qiladi (`premiumFrom`, `maxQualityFor`). |
| 12 | **JWT tekshiruvi**: `jsonwebtoken` satr kalit berilganda har so'rovda avval `createPublicKey` ni sinab, istisno tashlardi (auth so'rov CPU'sining ~8%). | `KeyObject` bir marta yaratiladi: 29.5 → 10.5 µs. Algoritm cheklovi (HS256), issuer/audience o'zgarmagan. |

Sinab ko'rilib, qaytarilganlar:

- Prisma `relationJoins` (har include bitta LATERAL so'rov): round-trip'lar kamaydi, lekin ba'zi albom/pleylist
  so'rovlarining rejasi 1–3 s ga yomonlashdi.
- `connection_limit=20`: ta'sir qilmadi. Cheklov ulanishlarda emas, Node jarayonining CPU'sida (6-bo'lim).

Migratsiya: `apps/api/prisma/migrations/20261223006100_load_perf`. Unda 4 ta ifodali GIN trgm indeks va albomlar
partial indeksi bor (faqat qo'shimcha; drift tekshiruvi bo'sh). Katta prod bazada avval
`CREATE INDEX CONCURRENTLY` bilan qo'lda yarating: migratsiya `IF NOT EXISTS` bilan ularni qayta qurmaydi.

Yangi env: `SEARCH_DB_MAX_CONCURRENCY` (standart 3, `.env.example` da).

## 6. Sig'im hisobi (ekstrapolyatsiya)

O'lchangan narx (aralash trafik, kesh ishlab turgan holat):

- API jarayoni: **~8.5 ms CPU/so'rov** (prepared statements bilan; `pgbouncer=true` bilan ~9.6). Taxminan 6–7 ms i
  Node asosiy oqimida, qolgani Prisma query engine oqimlarida.
- Node asosiy oqimi bitta yadro. Shuning uchun **bitta jarayon ~170 rps da to'yinadi**, unga 2 vCPU berilgan bo'lsa
  ham. Asosiy oqim to'yingach latentlik keskin oshadi (yuk tashlash mexanizmi yo'q).
- PostgreSQL: **~2.2 ms CPU/so'rov** (prepared) yoki ~4.6 ms (`pgbouncer=true`).
- PgBouncer: ~0.7 ms/so'rov. Bitta PgBouncer jarayoni bitta yadrodan ko'p ishlatolmaydi, ya'ni ~1300 rps.
- Redis: ~0.3 ms/so'rov.

3000 rps uchun (farazlar: shu trafik aralashmasi, kesh ulushi taxminan shunday, maqsadli yuklanish 70%):

| Komponent | Hisob | Tavsiya |
| --- | --- | --- |
| API | 3000 × 8.5 ms ≈ 25.5 vCPU; jarayon boshiga ≤150 rps (p95 < 300 ms bilan) | **≥20 instansiya**, har biri ~2 vCPU (≈40 vCPU). Yoki 1.5 vCPU li 25 ta. Hozirgi `API_REPLICAS=2` taxminan **~300 rps** beradi. |
| PostgreSQL | 3000 × 2.2 ms ≈ 6.6 vCPU | 8–12 vCPU li primary, `max_connections` ≥ 200. O'qish replikasi hozircha shart emas. |
| PgBouncer | 3000 × 0.7 ms ≈ 2.1 yadro | **3–4 jarayon** (`so_reuseport = 1`), yoki har API hostida bittadan. |
| Redis | ~1 yadro | bitta instansiya yetadi. `maxmemory` + `allkeys-lru`. Kesh kalitlari TTL bilan (eng uzuni 10 daqiqa). |

Ehtiyot bo'ling:

- Bu chiziqli ekstrapolyatsiya. 3000 rps da Redis/PG'dagi bog'liqliklar (masalan, mashhur trek `like_count` qatori)
  boshqacha bo'lishi mumkin.
- Kesh ulushi foydalanuvchilar soni va katalog dumiga bog'liq. Sovuq keshda (Redis tozalangan, deploy) birinchi
  daqiqalarda narx sezilarli yuqori.

## 7. Tavsiya etilgan sozlamalar

1. **Prisma'da prepared statement'larni yoqing.** Bu kodsiz eng katta yutuq: PG CPU 2× kam, instansiya sig'imi
   ~110 → ~150+ rps. PgBouncer ≥ 1.21 (prod'da 1.26) `max_prepared_statements` (prod'da 200) bilan transaction
   rejimida protokol darajasidagi prepared statement'larni qo'llaydi. Prisma'da `pgbouncer=true` esa har tranzaksiyada
   `DEALLOCATE ALL` yuboradi va keshni o'chiradi. Kerakli o'zgarishlar:
   - `DATABASE_URL` dan `pgbouncer=true` ni olib tashlash;
   - `pgbouncer.ini` da `ignore_startup_parameters = extra_float_digits,options,search_path` (Prisma `schema=` ni
     startup parametri sifatida yuboradi);
   - `apps/api/scripts/migrate.sh` dagi "transaction pool URL bilan migratsiya qilmaslik" tekshiruvini `pgbouncer=true`
     o'rniga host/port bo'yicha qilish.

   Bu o'zgarish deploy va xavfsizlik tekshiruviga taalluqli. Shuning uchun u shu PR'da qilinmadi, faqat o'lchandi.
2. **API instansiyalari:** jarayon boshiga ~1.5–2 vCPU, `connection_limit=10`. Instansiyalar sonini yuk bo'yicha
   oshiring: taxminan 150 rps ga bitta. Node jarayoniga 2 vCPU dan ko'p berish foyda bermaydi.
3. **Yuk tashlash:** jarayon to'yinganda navbat cheksiz o'sadi va p99 o'nlab soniyaga chiqadi. Event-loop kechikishiga
   qarab 503 qaytarish (masalan `@fastify/under-pressure`) va Traefik'da `inFlightReq` cheklovi tavsiya etiladi.
4. **PgBouncer:** `default_pool_size` 40 yetarli (instansiya boshiga 10 ulanish). 3000 rps da bir nechta jarayon
   kerak (`so_reuseport`), PG `max_connections` ≥ jami pool + 20.
5. **Meilisearch** majburiy deb hisoblansin. DB zaxirasi endi indeksli va bulkhead bilan cheklangan, lekin u faqat
   favqulodda holat uchun.
6. **Redis:** kesh + throttler + revocation bitta instansiyada ~0.3 ms/so'rov, 3000 rps da ~1 yadro. AOF yoqilgan
   bo'lsa diskni kuzating.
7. Keyingi kod ishlari (taxminiy ta'siri bo'yicha):
   - kesh o'tkazib yuborilganda trek/albom/artist sahifasini 8–12 Prisma so'rovi o'rniga bitta SQL (`json_agg`) bilan
     yig'ish — dumdagi so'rovlarning asosiy narxi shu;
   - `/me/history` (15 ms CPU) va `/me/likes/tracks` (11 ms) ni yengillashtirish;
   - `hideExplicitFor` va `tokenVersion` ni jarayon ichida qisqa muddat keshlash;
   - pino-http so'rov logi asosiy oqim CPU'sining ~9% i: prod'da `info` o'rniga namuna olish (sampling) mumkin.

## 8. Cheklovlar va halollik

- Sinov mashinasi 4 vCPU edi va boshqa jarayonlar bilan bo'lishilgan (load average ba'zan 12–16). k6 ham shu mashinada
  edi. Yakuniy raqamlar tinch paytda olingan, lekin ±20–30% shovqin bo'lishi mumkin.
- 2 instansiyali sinov (har biri 1 yadro) ham o'tkazildi. 160 rps da yiqildi, chunki 1 yadroli jarayonda Prisma engine
  oqimlari asosiy oqim bilan raqobatlashadi.
- 3000 rps da haqiqiy sinov o'tkazilmagan. 6-bo'lim — ekstrapolyatsiya.
- Tavsiya qo'shnilari 14 kunlik oyna bilan qurildi (30 kunlisi bu mashinada 10 daqiqadan oshdi). Bu kunlik worker
  vazifasi uchun alohida e'tibor talab qiladi.
- Kesh TTL'lari (30 s katalog sahifalari, 60 s qidiruv, 5 daqiqa "Siz uchun") moderatsiya kechikishi bilan muvozanat.
  To'g'ri yechim — takedown/tahrirda `catalog` (yoki obyekt) tegini invalidatsiya qilish.
