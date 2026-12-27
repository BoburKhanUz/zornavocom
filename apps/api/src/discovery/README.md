# Kashfiyot (discovery, search, charts, recommendations)

## Endpointlar
| Marshrut | Auth | Kesh |
|---|---|---|
| `GET /home?platform=` | ixtiyoriy | anonim: `public, s-maxage=120`; kirgan: `private` |
| `GET /genres`, `/genres/:idOrSlug`, `/moods`, `/moods/:idOrSlug` | ixtiyoriy | public |
| `GET /collections?genre&mood&limit&cursor`, `/collections/:id` | ixtiyoriy (shaxsiy — faqat egasi) | public / private |
| `GET /tracks/:id/lyrics?lang=` | ixtiyoriy | `s-maxage=86400` |
| `GET /artists/:id/top-tracks`, `/discography`, `/related` | ixtiyoriy | public |
| `GET /charts`, `/charts/:period?type&genre&country&date&limit` | ixtiyoriy | public |
| `GET /search?q&type&limit&cursor&genre&explicit`, `/search/suggest` | ixtiyoriy, throttle | anonim: `public, s-maxage=120`; kirgan: `private` |
| `GET|POST|DELETE /me/search/recent` | kerak | — |
| `GET /me/recommendations`, `/me/discover-weekly`, `POST /radio`, `GET /radio/:sid/next` | kerak | — |
| `GET /admin/search/status`, `POST /admin/search/reindex` | `catalog.read` / `catalog.write` + 2FA, audit | — |
| `POST /admin/charts/rebuild` | `editorial.manage` + 2FA, audit | — |
| `POST /admin/recommendations/recompute` | `ops.manage` + 2FA, audit | — |

## Cloudflare
- Ommaviy javoblar `Cache-Control: public, max-age, s-maxage` va zaif `ETag` bilan; `If-None-Match` → 304.
- `Vary: Accept-Language, Authorization, X-Client-Platform, CF-IPCountry`. Cloudflare `Vary` ni hisobga olmaydi,
  shuning uchun **kesh qoidasi**: `Authorization` sarlavhasi yoki auth cookie bo'lgan so'rovlarni *bypass* qiling;
  kesh kalitiga `Accept-Language` (yoki `?locale`), `CF-IPCountry` va `?platform` ni qo'shing.
- `CF-IPCountry` faqat `TRUST_PROXY` + `TRUSTED_PROXY_CIDRS` orqali kelganda ishoniladi; aks holda `default_territory` sozlamasi.

## Ichki kesh (Redis)
`dc:v1:<nom>:<teglar versiyalari xeshi>` — teg versiyasi (`dc:tag:<teg>`) oshirilsa, bog'liq kalitlar eskiradi.
Teglar: `DISCOVERY_CACHE_TAGS` (`@zornavo/shared`). Katalog/tahririy o'zgarishlarda boshqa modullar
`DiscoveryCacheService.invalidate([...])` yoki `discovery` navbatiga `{type:'cache.invalidate', tags}` yuboradi.
Redis ishlamasa kesh chetlab o'tiladi.

## Navbatlar (worker kontrakti, `@zornavo/shared`)
Yagona reestr: `packages/shared/src/contracts/worker-jobs.ts` (`JOBS`, `jobPayloadSchemas`, `defaultJobId`).
Producer — API `QueueProducer.add(name, data)` (sxema bilan tekshiradi, deterministik jobId, `:` taqiqlangan).
- `search-index`, job `index`: `{op:'upsert'|'delete', entity, ids}` yoki `{op:'reindex', entity?}`. Katalog o'zgarganda
  `SearchIndexProducer.changed(entity, ids)` / `removed(entity, ids)` (500 tadan bo'laklab). Worker →
  `SearchIndexService.handleJob`. Qo'shimcha `sync-changed` (worker jadvali, 5 daq): `updated_at`/`release_at` bo'yicha kursor.
- `discovery`, job nomi = `type`: `charts.build {period, date?}`, `recs.neighbours {days?}`, `recs.discover_weekly`,
  `artists.monthly_listeners`, `cache.invalidate {tags}`. Worker → `DiscoveryJobsService.run`.

Jadval (worker `SCHEDULES`, Asia/Tashkent): `charts.build daily` 01:10 (kunlik statistika 00:20 dan keyin), `weekly`
dushanba 01:30, `monthly` 1-sanada 01:50; `recs.neighbours` 02:15; `artists.monthly_listeners` 02:45;
`recs.discover_weekly` dushanba 05:00. Worker'da chart/tavsiya/oylik tinglovchilar uchun alohida kod YO'Q.

## CLI
```bash
pnpm --filter @zornavo/api discovery reindex [track|album|artist|playlist]
pnpm --filter @zornavo/api discovery charts daily|weekly|monthly [YYYY-MM-DD]
pnpm --filter @zornavo/api discovery recs [days]
pnpm --filter @zornavo/api discovery discover-weekly
pnpm --filter @zornavo/api discovery monthly-listeners
pnpm --filter @zornavo/api discovery job <queue> '<json>'
```
Reindeks bir jarayon ichida obyekt turi bo'yicha ketma-ket bajariladi; CLI va API'da bir vaqtda ishga tushirmang.

## Qidiruv
Meilisearch (`MEILI_URL`, `MEILI_MASTER_KEY`, `MEILI_INDEX_PREFIX`, `MEILI_TIMEOUT_MS`): har hujjatda lotin va kirill
shakllari, tutuq belgilari (oʻ/o'/o‘/ʼ) normallashtiriladi, typo tolerance, sinonimlar (`search_config.synonyms`),
`popularity:desc` reyting qoidasi. Meili sozlanmagan yoki xato bersa — PostgreSQL `pg_trgm` zaxirasi (`engine:'db'`).
Natijalar har doim DB'dan qayta o'qiladi (ko'rinish qoidalari, hudud, explicit) — indeks eskirgan bo'lsa ham xavfsiz.

## Chartlar
Trek chartlari `charts`/`chart_entries` snapshotlari (umumiy, mamlakat bo'yicha `daily_track_stats.by_country`,
faol yuqori darajali janrlar). Albom/artist chartlari kunlik statistikadan o'qishda hisoblanadi va keshlanadi
(sxemada faqat trek yozuvlari bor).

## Tavsiyalar
- Qo'shnilar: `recs_config.windowDays` ichidagi tinglashlar bo'yicha co-occurrence, kosinus `co/sqrt(ca*cb)`,
  Redis ZSET `recs:nb:t:<id>` / `recs:nb:a:<id>` (TTL 3 kun).
- Radio: Redis sessiya `radio:<userId>:<sid>` (6 soat), takrorlanmaydi, artist bo'yicha cheklov, katalog tugasa
  ko'rilganlar qayta ishlatiladi (cheksiz). Sessiya kaliti foydalanuvchiga bog'langan (boshqa foydalanuvchi — 404).
- Discover Weekly: `playlists` (kind `system`, private, `metadata.system='discover_weekly'`) — har hafta yangilanadi.
  Kutubxona moduli tizim pleylistlarini tahrirlashni taqiqlashi kerak.

## Oylik tinglovchilar
Har kecha 28 kunlik `COUNT(DISTINCT user_id)` (`play_events`, counted, featured artistlar ham) → `artists.monthly_listeners`.
Hajm oshganda: kunlik HyperLogLog (`PFADD hll:artist:<id>:<kun>`) va `PFCOUNT` 28 kalit bo'yicha.
