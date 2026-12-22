# Runbook: backup va tiklash (PostgreSQL, Redis, media)

> Qisqa ma'lumotnoma: `infra/README.md` → 7-bo'lim. Bu hujjat — amaliy tartib, RPO/RTO va drill natijalari.
> Buyruqlardagi `dc` — `infra/README.md` 5-bo'limdagi alias (`docker compose ... -f docker-compose.yml -f compose.db.yml ...`).

## 1. Nima himoyalangan

| Qatlam | Usul | Qayerga | Shifrlash | Jadval (Asia/Tashkent) |
| --- | --- | --- | --- | --- |
| PostgreSQL WAL (PITR) | `archive_command` → `wal-push.sh` → WAL-G, `archive_timeout=60s` | R2 `zornavo-backups/walg/<env>` | libsodium (`WALG_LIBSODIUM_KEY`) | uzluksiz |
| PostgreSQL base backup | `backup-now.sh` (WAL-G, zstd) + `retention.sh` | ↑ | ↑ | har kecha 02:30 |
| PostgreSQL mantiqiy dump | `logical-dump.sh` (`pg_dump -Fc \| age`) | R2 `zornavo-backups/logical/<env>/` (+ `.sha256`) | age, **faqat public kalit serverda** | yakshanba 03:30, 8 hafta |
| Ikkinchi nusxa | `sync-secondary.sh wal` / `media` (rclone copy, write-only kalit) | S3/B2 (object lock) | WAL-G shifri / rclone crypt | har soat :17 / 04:00 |
| Tiklash sinovi | `verify-restore.sh` (toq oy — R2, juft — S3/B2) | — | — | oyning 3-kuni 05:00 |
| Redis | AOF (`appendfsync everysec`) + RDB, lokal volume | serverda | — | — |
| Media (asl audio/video) | R2 `zornavo-originals` + `sync-secondary.sh media` | S3/B2 `media-crypt/` | rclone crypt | har kecha 04:00 |

**Nega ikki xil PostgreSQL nusxasi:** WAL-G fizik nusxasi tez tiklanadi va istalgan soniyaga qaytaradi (PITR), lekin
bir xil PG major versiyasi va libsodium kalitiga bog'liq. Mantiqiy dump — mustaqil: boshqa PG versiyasiga, boshqa
serverga, faqat bitta jadvalni tiklash mumkin; age bilan shifrlangan va yopiq kalit serverda yo'q (server buzilsa
ham eski dump'lar o'qilmaydi).

**Redis backup qilinmaydi (ataylab):** obunalar, to'lovlar, royalti, tinglashlar — hammasi PostgreSQL'da. Redis'da:
BullMQ navbatlari, rate limit hisoblagichlari, sessiya bekor qilish keshi (DB'da ham bor — fail closed), integratsiya
keshi. Redis yo'qolsa: worker ishga tushganda takroriy (repeatable) vazifalarni qayta ro'yxatdan o'tkazadi; jarayondagi
vazifalar yo'qoladi → [incident-response.md → Redis down](incident-response.md#redis-down) dagi qayta yuborish qadamlari.

## 2. RPO / RTO

| Ssenariy | RPO (yo'qotiladigan ma'lumot) | RTO (tiklash vaqti) | Asos |
| --- | --- | --- | --- |
| Noto'g'ri `DELETE`/`UPDATE`, yomon migratsiya | 0 (xato oldidagi soniyaga PITR) | 30–60 daq (50 GB) | WAL-G base + WAL replay |
| DB volume / server yo'qoldi, R2 ishlaydi | ≤ 1 daq (`archive_timeout=60`) | 1.5–3 soat (yangi server + tiklash) | `first-deploy.md` + 4-bo'lim |
| R2 ham ishlamaydi | ≤ 1 soat (ikkinchi provayder, soatlik nusxa) | 2–4 soat | `restore.sh --source secondary` |
| WAL-G kaliti yoki fizik nusxalar buzilgan | ≤ 7 kun (haftalik mantiqiy dump) | 1–2 soat (50 GB `pg_restore -j4`) | `logical-restore.sh` |
| Redis yo'qoldi | navbatdagi bajarilmagan vazifalar | 5–15 daq | qayta yuborish (incident-response) |

**O'lchangan qiymatlar (lokal drill, 2026-12-22, 3-bo'lim):** 1 000 000 `play_events` qatori + 600 foydalanuvchi,
224 MB baza: base backup 3.2 s (224 MB → 72 MB siqilgan+shifrlangan), WAL arxiv kechikishi 0.7 s, PITR (fetch +
~22 WAL segment replay + promote) 7.8 s, mantiqiy dump 8.8 s (83 MB), mantiqiy tiklash 9.4 s, `verify-restore.sh`
13.2 s. Production'da asosiy farq — R2 tarmoq tezligi: ~100 MB/s bilan 50 GB base backup ≈ 10 daq yuklab olish +
WAL replay (kunlik WAL hajmiga bog'liq, odatda 10–30 daq). Haqiqiy RTO har oylik `verify-restore.sh` natijasida
Telegram'ga keladi (`zornavo_backup_verify_duration_seconds`).

**Monitoring:** `BaseBackupTooOld` (> 26 soat), `PostgresWalArchiveStale` (> 15 daq), `PostgresWalArchivingFailing`,
`SecondaryWalSyncTooOld` (> 3 soat), `LogicalBackupTooOld` (> 8 kun), `RestoreTestTooOld` (> 35 kun),
`BackupRunFailed` — `infra/prod/monitoring/prometheus/rules/backup.yml`, `postgres.yml`.

## 3. Drill (har chorakda, va backup skriptlari o'zgarganda)

`infra/backup/drill.sh` — haqiqiy skriptlar bilan to'liq sinov, production'ga tegmaydi:

1. vaqtinchalik manba klaster (PG16, data checksums, `archive_command = wal-push.sh`), sxema (`--schema-cmd`) + sintetik
   ma'lumot (`sql/drill-data.sql`: foydalanuvchilar, bir necha oylik `play_events` partitsiyalari);
2. `backup-now.sh` → base backup; keyin yana yozuvlar → `pg_create_restore_point('drill_pitr')` → barmoq izi;
3. "xato": o'tgan oy partitsiyasi to'liq `DELETE`, foydalanuvchilar o'chirildi/buzildi → WAL arxivlanishini kutish;
4. `logical-dump.sh` (throwaway age kaliti);
5. `restore.sh --target-name drill_pitr` → yangi klaster → **har bir jadval va partitsiya** bo'yicha qatorlar soni + md5
   (`sql/fingerprint.sql`) restore point'dagi holat bilan bir xil, "xato" o'zgarishlar yo'q;
6. `logical-restore.sh` → yangi baza → barmoq izi dump vaqtidagi holat bilan bir xil; boshqa age kaliti bilan ochilmaydi;
7. `sanity.sql` va `verify-restore.sh` (oylik cron skriptining o'zi).

Lokal ishga tushirish (Docker shart emas; kerak: PG16 server binarlari, `wal-g`, `rclone`, `age`, `jq`; S3 — MinIO yoki
`moto_server`):

```bash
export WALG_S3_PREFIX=s3://zornavo-drill/walg/drill-$(date +%s) \
       AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test AWS_ENDPOINT=http://127.0.0.1:9000 \
       DRILL_DIR=/var/tmp/zornavo-drill DRILL_ROWS=1000000 SRC_PORT=55501 DST_PORT=55502
infra/backup/drill.sh --schema-cmd "cd apps/api && sh scripts/migrate.sh && pnpm -s prisma:seed"
cat /var/tmp/zornavo-drill/report.txt
```

Production serverda (staging bucket/prefiks bilan, jonli bazaga tegmaydi):

```bash
dc run --rm --no-deps --entrypoint bash -e WALG_S3_PREFIX=s3://zornavo-backups/walg/drill-$(date +%Y%m%d) \
  -v /opt/zornavo/infra/backup:/drill:ro backup -c 'DRILL_DIR=/scratch/drill /drill/drill.sh'
```

Oxirgi natija (1M qator): `OK pitr: 182 jadval/partitsiya, 1000963 qator — soni va md5 bir xil`,
`OK logical: 182 jadval/partitsiya, 813221 qator`, `OK verify-restore.sh primary`. Drill topgan va tuzatilgan xatolar:
`verify-restore.sh` har oy yiqilardi (`max_connections=20` < primary 200 → "recovery aborted because of insufficient
parameter settings"; endi `hot_standby=off`), `restore_command`/`sanity.sql` yo'llari qattiq yozilgan edi, rclone
read-only konteynerda `~/.rclone.conf` ni o'qishga urinardi.

## 4. Tiklash tartiblari

### 4.1. PITR (noto'g'ri DELETE, yomon migratsiya) — asosiy yo'l

`infra/README.md` → "Point-in-time restore" (1–8 qadam) aynan shu: yozishni to'xtatish → yangi volume → `restore.sh
--target-time "YYYY-MM-DD HH:MM:SS+05"` → `PG_DATA_VOLUME=<yangi>` → `dc up -d postgres` → tekshirish →
`ALTER SYSTEM RESET ...` → darhol `backup-now.sh`. Eslatmalar:

- Vaqtni Loki/audit logdan aniqlang (`audit_logs.created_at`, `{service="api"} |= "DELETE"`); shubha bo'lsa, xatodan
  1–2 daqiqa oldingi vaqtni tanlang va kerakli qatorlarni eski volume'dan qo'lda ko'chiring.
- Faqat bir nechta qator kerak bo'lsa butun bazani qaytarmang: tiklangan volume'ni **alohida** konteynerda ko'taring
  (`dc run --rm --no-deps -v $NEW:/var/lib/postgresql/data --name pg-restore postgres`) va kerakli qatorlarni
  `COPY ... TO STDOUT` / `psql \copy` bilan jonli bazaga ko'chiring.
- Tiklangan klaster yangi timeline'da WAL arxivlashni davom ettiradi (WAL-G timeline'larni ajratadi) — bu to'g'ri.

### 4.2. Butun server yo'qoldi

1. [first-deploy.md](first-deploy.md) 1–6 bosqich (server, bootstrap, sirlar — yangi server age kaliti `.sops.yaml` ga
   qo'shilib, offline kalit bilan qayta shifrlanadi, TLS).
2. `deploy.sh production render`, so'ng 4.1 dagi 3–7 qadam `--target-time` siz (eng oxirgi arxivlangan holat).
3. `dc up -d` → `backup-now.sh` → `verify-restore.sh primary`.

### 4.3. R2 ishlamaydi → ikkinchi provayderdan

`restore.sh --dest ... --source secondary` (faqat o'qish kaliti `SECONDARY_RO_*`). WAL nusxasi soatlik — oxirgi
≤ 1 soat yo'qolishi mumkin. Tiklangandan keyin R2 qaytguncha `WALG_ARCHIVE_DISABLED=false` qoldiring: arxivlash
xato beradi (`PostgresWalArchivingFailing`), WAL `pg_wal` da to'planadi — diskni kuzating; uzoq davom etsa
`WALG_S3_PREFIX` ni vaqtincha ikkinchi provayderdagi yangi prefiksga (o'qish+yozish kaliti bilan) yo'naltiring.

### 4.4. Mantiqiy dump'dan tiklash (WAL-G nusxalari yaroqsiz yoki boshqa PG versiyasiga ko'chish)

```bash
# 1) Egasi offline age kalitini serverga VAQTINCHA olib keladi (tmpfs):
install -m 0600 /dev/stdin /run/zornavo/backup-owner.key   # kalitni joylashtiring, Ctrl-D
# 2) Bo'sh baza yarating va tiklang (zornavo_migrator egasi bo'lgani ma'qul):
dc exec postgres psql -U postgres -c "CREATE DATABASE zornavo_restore OWNER zornavo_migrator"
dc run --rm --no-deps -v /run/zornavo/backup-owner.key:/run/key:ro --entrypoint logical-restore.sh backup \
  --identity /run/key --object LATEST --dbname "postgresql://postgres@postgres:5432/zornavo_restore"
#    bitta jadval: ... --table play_events_2026_11 --dbname .../zornavo_restore
# 3) Kalitni o'chiring:
shred -u /run/zornavo/backup-owner.key
```

Keyin `zornavo_restore` ni tekshirib, `ALTER DATABASE zornavo RENAME TO zornavo_old; ALTER DATABASE zornavo_restore
RENAME TO zornavo;` (api/worker to'xtatilgan holda), rollar huquqlari: `infra/prod/postgres/init/01-roles.sh` dagi
GRANT'larni qayta bajaring (dump `--no-owner --no-privileges` bilan olingan).

### 4.5. Media

Asl fayllar R2 `zornavo-originals` da (versioning tavsiya). R2 yo'qolsa: `rclone copy secondarycrypt:originals
r2media:zornavo-originals` (o'qish kaliti), so'ng worker HLS'ni qayta yaratadi (admin → media → qayta ishlash).

## 5. Kalitlar (yo'qotilsa — backup'lar foydasiz)

| Kalit | Qayerda | Offline nusxa |
| --- | --- | --- |
| `WALG_LIBSODIUM_KEY` | sops (`production.env.sops`), konteynerga Docker secret | **SHART** — seyf + parol menejeri |
| `RCLONE_CRYPT_PASSWORD/SALT` | sops | **SHART** |
| Mantiqiy dump age **yopiq** kaliti | faqat egasida (serverda YO'Q) | **SHART** — ikki joyda |
| `BACKUP_AGE_RECIPIENTS` (public) | sops/env | shart emas |

Yaratish: `age-keygen -o backup-owner.key` (offline kompyuterda), `age-keygen -y backup-owner.key` → `BACKUP_AGE_RECIPIENTS`.
Ikkinchi ega (zaxira) uchun ham kalit yarating va ikkala public kalitni bo'sh joy bilan yozing.

**Mavjud klasterda bir martalik:** yangi `pg_read_all_data` huquqi (init skript faqat birinchi ishga tushishda bajariladi):

```bash
dc exec postgres psql -U postgres -d zornavo -c "GRANT pg_read_all_data TO zornavo_backup"
dc exec backup logical-dump.sh   # birinchi dump'ni darhol tekshirish
```
