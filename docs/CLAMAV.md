# ClamAV — yuklangan fayllar antivirusi

Yuklash oqimi: brauzer → Cloudflare R2 (presigned URL, fayl serverdan o'tmaydi) → worker (`apps/worker`, BullMQ)
asl faylni yuklab oladi va tekshiradi. Tartib (`media.processor.ts → processAsset`):

1. yuklab olish (shu oqimda SHA-256 hisoblanadi — fayl qayta o'qilmaydi);
2. hajm (`SIZE_MISMATCH`), magic bytes, ffprobe, tur/davomiylik/o'lcham chegaralari — **arzon tekshiruvlar avval**:
   baribir rad etiladigan fayl uchun clamd uyg'otilmaydi;
3. **ClamAV** (zararli → `MALWARE_DETECTED`, yuklama o'chiriladi);
4. arxiv (originals bucket) → transkod (HLS) / rasm variantlari.

## Rejimlar (`CLAMAV_MODE`)

| | `daemon` (standart) | `ondemand` |
| --- | --- | --- |
| clamd | alohida `clamav` konteyneri (`clamav/clamav:1.4`), doim ishlaydi | worker image'idagi clamd (Debian `clamav-daemon` 1.4 LTS), faqat skan paytida |
| Ulanish | INSTREAM, TCP 3310 (`CLAMAV_HOST`) | INSTREAM, unix socket (`/tmp/zornavo-clamd/clamd.sock`) |
| Doimiy RAM | ~1.0–1.5 GB | 0 |
| Imzolar | clamav konteyneridagi freshclam daemon | worker taymeri: `freshclam` har `CLAMAV_UPDATE_HOURS` soatda (volume `worker-clamav-db`) |
| Compose | `docker-compose.yml` | + `compose.clamav-ondemand.yml` (deploy.sh `CLAMAV_MODE=ondemand` bo'lsa o'zi ulaydi) |

Kichik yoki boshqa loyihalar bilan umumiy server uchun (masalan 8 GB RAM, yuklashlar kam) — `ondemand`.
Yuklashlar ko'p va RAM yetarli bo'lsa — `daemon` (birinchi skan kechikishi yo'q).

### ondemand qanday ishlaydi

- **Lazy start** (`ClamdSupervisor`, `apps/worker/src/media/clamd-supervisor.ts`): skan kerak bo'lganda clamd
  worker konteyneri ichida ishga tushadi, `PING` javob bergach skan qilinadi. Parallel vazifalar bitta ishga
  tushirishni kutadi (single-flight). Konfiguratsiya ish vaqtida `/tmp` ga yoziladi (root FS faqat o'qish uchun);
  INSTREAM vaqtinchalik fayllari — `WORK_DIR/clamd-tmp`.
- **Issiq qayta ishlatish**: bir reliz treklari/muqovasi ketma-ket keladi — clamd ishlab turadi; oxirgi skandan
  `CLAMAV_IDLE_SHUTDOWN_SEC` (300 s) o'tgach to'xtatiladi va xotira bo'shaydi.
- **Natija keshi** (`scan-cache.ts`, Redis): `clamav:clean:<sha256>:<dbVersion>` (30 kun) — bir xil fayl (qayta
  yuklash, bir muqova bir nechta relizda) **aynan shu imzo bazasi versiyasi** bilan toza chiqqan bo'lsa qayta
  skanerlanmaydi. Versiya: clamd ishlayotgan bo'lsa `VERSION` javobi, aks holda diskdagi `daily.cld/cvd` sarlavhasi
  (clamd ishga tushsa aynan shuni yuklaydi). Baza yangilangach kalit mos kelmaydi → qayta skan.
  `clamav:infected:<sha256>` — zararli fayl versiyadan qat'i nazar darhol rad etiladi; zararli natija hech qachon
  "toza" sifatida yozilmaydi. Redis xatosi yoki versiya noma'lum — oddiy skan. Kesh daemon rejimida ham ishlaydi.
- **Imzolar** (`ClamavUpdater`): worker ishga tushganda va har 10 daqiqada muddat tekshiriladi; `freshclam`
  oxirgi urinishdan `CLAMAV_UPDATE_HOURS` (standart 6, kamida 1 — ClamAV CDN talabi) o'tgan bo'lsa ishga tushadi
  (`database.clamav.net`, inkremental cdiff). Baza umuman yo'q bo'lsa — darhol (birinchi skan uni kutadi; muvaffaqiyatsiz
  bo'lsa 10 daqiqadan keyin qayta). Chastota va lock volume'dagi fayllar bo'yicha — umumiy volume'li replikalar ham
  soatiga bir martadan ko'p so'ramaydi. Yangi baza kelganda ishlab turgan clamd bo'sh paytda to'xtatiladi va keyingi
  skan yangi bazani yuklaydi (RELOAD ishlatilmaydi — `ConcurrentDatabaseReload no` rejimida u skanlarni bloklaydi,
  o'lchab ko'rilgan).
- **Xotira sozlamalari** (`clamd.conf`): `ConcurrentDatabaseReload no` (reloadda 2× RAM yo'q), `SelfCheck 0`,
  `MaxThreads` = `WORKER_MEDIA_CONCURRENCY` (≤ 4), `StreamMaxLength/MaxFileSize/MaxScanSize 2000M` (yuklash
  siyosati: audio ≤ 1 GB, rasm ≤ 30 MB; ClamAV 2 GB dan katta faylni texnik jihatdan skanerlay olmaydi).

### Xavfsizlik darajasi (ikkala rejimda bir xil)

- Har fayl skanerlanadi; kesh faqat baytma-bayt bir xil fayl (SHA-256) + bir xil imzo bazasi uchun.
- **Fail closed**: clamd ishga tushmasa, crash bo'lsa, baza yo'q bo'lsa, javob kutilmagan bo'lsa (`size limit
  exceeded`, `ERROR`) — `ClamdUnavailableError`/xato, BullMQ vazifani backoff bilan qayta uriniladi; fayl hech qachon
  "skip" qilinmaydi.
- Imzolar yangilanadi (6 soatda); 3 kundan eski baza — worker `/health` → `degraded`, `WorkerClamavDbStale` ogohlantirishi.
- Productionda: daemon → `CLAMAV_HOST` majburiy (env tekshiruvi); ondemand → ishga tushishda `clamd`, `freshclam`
  bajariladigan va `CLAMAV_DB_DIR` yoziladigan bo'lishi tekshiriladi (bo'lmasa worker aniq xato bilan to'xtaydi).

## O'lchovlar (lokal, ClamAV 1.4.6, daily 28220, 3.63 mln imzo, 4 vCPU Xeon 2.1 GHz)

| Ko'rsatkich | Qiymat |
| --- | --- |
| clamd RSS baza yuklangach | **~970 MB** (969–970 MB, uch o'lchov) |
| Sovuq start (clamd → PING) | 7.3–9.8 s (sekinroq diskli VM'da 10–30 s bo'lishi mumkin; `CLAMAV_START_TIMEOUT_SEC=180`) |
| Issiq skan (256 KB fayl) | 4–5 ms |
| Birinchi freshclam (bo'sh volume, ~108 MB) | ~9–10 s; `TestDatabases` paytida qisqa vaqt yana ~0.9 GB |
| Bo'sh turgach | clamd jarayoni yo'q, ~970 MB bo'shaydi (konteyner: 1.83 GiB → 0.92 GiB, qolgani jest + sahifa keshi) |
| Image hajmi | +~42 MB (clamav-daemon, clamav-freshclam va bog'liqliklari) |

Cho'qqi: worker + ~1.1 GB (clamd) + freshclam testi paytida qisqa vaqt ~0.9 GB. `compose.clamav-ondemand.yml` worker
limitini `WORKER_MEMORY_LIMIT_ONDEMAND` (standart 7G = avvalgi 6G + clamd) qiladi — bu chegara, rezerv emas.

## Metrikalar va holat

- `zornavo_worker_clamd_state{state}` (stopped/starting/ready/stopping), `zornavo_worker_clamd_start_seconds`,
  `zornavo_worker_clamd_events_total{event}` (start, start_failed, crash, idle_stop, db_refresh),
  `zornavo_worker_clamav_scans_total{result,source}` (source=cache — keshdan), `zornavo_worker_clamav_updates_total{result}`,
  `zornavo_worker_clamav_db_version`, `zornavo_worker_clamav_db_built_timestamp_seconds` (yoshi: `time() - …`).
- `GET :9464/health` → `clamav: { mode, state, dbVersion, dbBuiltAt, dbAgeHours, stale }`.
- Redis: `clamav:db:version`, `clamav:db:built_at`, `clamav:db:checked_at` (diagnostika).

## Sozlamalar

| O'zgaruvchi | Standart | |
| --- | --- | --- |
| `CLAMAV_MODE` | `daemon` | `daemon` \| `ondemand` |
| `CLAMAV_HOST`, `CLAMAV_PORT` | —, 3310 | daemon rejimi |
| `CLAMAV_TIMEOUT_MS` | 120000 | bitta skan |
| `CLAMAV_IDLE_SHUTDOWN_SEC` | 300 | ondemand, ≥ 30 |
| `CLAMAV_UPDATE_HOURS` | 6 | ondemand, 1–168 |
| `CLAMAV_DB_DIR` | `/var/lib/clamav` | ondemand, doimiy volume |
| `CLAMAV_START_TIMEOUT_SEC` | 180 | ondemand |
| `CLAMD_PATH`, `FRESHCLAM_PATH` | image: `/usr/sbin/clamd`, `/usr/bin/freshclam` | ondemand |
| `WORKER_MEMORY_LIMIT_ONDEMAND` | `7G` | compose (ondemand) |

## Rejimni almashtirish

- **ondemand'ga**: sirlarda `CLAMAV_MODE=ondemand` → `deploy.sh <env> up` (yoki keyingi deploy). deploy.sh
  `compose.clamav-ondemand.yml` ni qo'shadi va eski `clamav` konteynerini o'chiradi. Birinchi skan oldidan freshclam
  bazani `worker-clamav-db` volume'iga yuklaydi (~10 s).
- **daemon'ga qaytish**: `CLAMAV_MODE=daemon` (yoki qatorni o'chirish) → `deploy.sh <env> up`. `clamav` konteyneri
  qayta ishga tushadi (o'z `clamav-db` volume'i saqlangan). `worker-clamav-db` volume'ini keyin
  `docker volume rm <loyiha>_worker-clamav-db` bilan o'chirish mumkin.

## Tekshirish (haqiqiy clamd)

`apps/worker/test/clamav-ondemand.int-spec.ts` — EICAR (bo'laklardan yig'iladi, repoda butun saqlanmaydi) topiladi,
toza fayl o'tadi, sovuq start va RSS o'lchanadi, bo'sh turgach clamd to'xtaydi. clamd/freshclam bor muhitda:

```bash
CLAMAV_IT_DB_DIR=/path/to/writable/dir pnpm --filter @zornavo/worker exec jest --selectProjects integration --testPathPattern clamav-ondemand
```

## Ma'lum cheklovlar

- 2000 MB dan katta fayl (yuklash siyosati videoga 8 GB gacha ruxsat beradi) ClamAV tomonidan skanerlanmaydi:
  clamd `size limit exceeded` qaytaradi → vazifa qayta uriniladi → dead-letter (fail closed). daemon rejimida
  `clamav/clamav` image'ining standart `StreamMaxLength` 100M — 100 MB dan katta audio/video ham shu holatga tushadi
  (ondemand'da chegara 2000M).
