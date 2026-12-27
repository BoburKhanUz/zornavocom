# Runbook: hodisalarga javob (operatsion)

Xavfsizlik hodisalari (sizib chiqish, buzilish, xabar berish majburiyati): `infra/SECURITY.md` → 6-bo'lim.
Bu hujjat — texnik nosozliklar. Prometheus ogohlantirishlaridagi `runbook` annotatsiyasi shu bo'limlarga ishora qiladi.

**Umumiy tartib:** (1) Telegram'da "olindi" deb yozing (kim, qachon) → (2) ta'sirni baholang (foydalanuvchilar
tinglay oladimi, kira oladimi, to'lay oladimi) → (3) avval **tiklang** (rollback, failover, qayta ishga tushirish),
keyin sababini qidiring → (4) har 30 daqiqada holat yangilang → (5) SEV1/SEV2 uchun 5 ish kunida post-mortem.

| Daraja | Misol | Javob |
| --- | --- | --- |
| SEV1 | API to'liq ishlamaydi, DB yo'q, ma'lumot yo'qolishi, to'lovlar butunlay to'xtagan | darhol, 24/7 |
| SEV2 | OTP kelmayapti, yuklash/transkodlash to'xtagan, bitta to'lov provayderi ishlamaydi | 30 daqiqa ichida |
| SEV3 | sekinlik, bitta funksiya, backup ogohlantirishi | ish vaqtida |

Buyruqlardagi `dc` — `infra/README.md` 5-bo'limdagi alias. Loglar: Grafana → Explore → Loki
(`{service="api"}`, `{service="worker"}`), yoki `dc logs --since 15m api`.

---

## API down / 5xx

Ogohlantirishlar: `ApiBackendDown`, `ApiReplicaUnhealthy`, `High5xxRate`, `ApiRouteErrorRateHigh`, Uptime Kuma.

1. **Oxirgi deploy?** `cat /opt/zornavo/state/production/history.log | tail -3`. Deploydan keyin boshlangan bo'lsa —
   darhol `./deploy.sh production rollback` ([deploy-rollback.md](deploy-rollback.md)).
2. `dc ps api` — konteynerlar `healthy`mi? `dc logs --tail 200 api` — `Kutilmagan xato`, env validatsiyasi
   (`Invalid environment`), Prisma `P1001` (DB), `ECONNREFUSED redis`.
3. Bog'liqliklar: `dc exec api node -e "fetch('http://127.0.0.1:4000/health').then(r=>r.text()).then(console.log)"`
   (`degraded` = DB yoki Redis; tafsilot `/health/details` — `METRICS_TOKEN` Bearer bilan, faqat ichkaridan). DB → [DB to'ldi / ishlamaydi](#db-toldi--ishlamaydi); Redis → [Redis down](#redis-down).
4. Faqat bitta route 5xx (`ApiRouteErrorRateHigh{route=...}`) → Sentry'da o'sha route xatosi; kerak bo'lsa feature
   flag bilan o'chirish (admin → Ops → Flags) yoki rollback.
5. Resurslar: `docker stats`, `HighMemoryUsage`/`HighCpuLoad` → [scaling.md](scaling.md). OOM:
   `dmesg -T | grep -i oom`.
6. Traefik/Cloudflare: origin'dan to'g'ridan-to'g'ri `curl -sk --resolve api.zornavo.com:443:127.0.0.1
   https://api.zornavo.com/health` (AOP mTLS yoqilgan bo'lsa Cloudflare'siz rad etiladi — `dc logs traefik`).
   Cloudflare 52x xatolari: 521 — origin javob bermayapti (traefik/firewall), 525/526 — TLS (origin sertifikati).
7. Hammasi ishlamasa: `./deploy.sh production up` (render + up -d), keyin qayta tekshiring.

Texnik xizmat sahifasi: admin → Sozlamalar → `maintenance_mode = {enabled: true, message: {...}}` (klientlar
ko'rsatadi) — API ishlayotgan bo'lsa. API umuman ishlamasa — Cloudflare'da maintenance Worker/Custom error page.

## API sekin

Ogohlantirishlar: `HighLatencyP95` (Traefik), `ApiLatencyP99High`, `ApiEventLoopLagHigh`.

1. DB: `PostgresTooManyConnections`, `PostgresLongRunningTransaction`? Eng og'ir so'rovlar:
   `dc exec postgres psql -U postgres -d zornavo -c "select left(query,120), calls, round(mean_exec_time) ms from
   pg_stat_statements order by total_exec_time desc limit 10"`; qulflar:
   `select pid, wait_event_type, left(query,80), now()-xact_start from pg_stat_activity where state<>'idle' order by 4 desc`.
   Osilib qolgan tranzaksiya: `select pg_terminate_backend(<pid>)` (avval nimaligini tushuning).
2. PgBouncer kutish navbati (`stats_users = zornavo_exporter`):
   `dc exec postgres sh -c 'PGPASSWORD="$(cat /run/secrets/pg_exporter_password)" psql -h pgbouncer -p 6432 -U zornavo_exporter pgbouncer -c "show pools"'`
   (`cl_waiting` > 0 uzoq vaqt) → [scaling.md → PgBouncer](scaling.md#pgbouncer).
3. Event loop lag (CPU) → API replikalari ([scaling.md](scaling.md#api-replikalari)).
4. Meilisearch sekin → qidiruv; Redis `latency doctor`.

## DB to'ldi / ishlamaydi

Ogohlantirishlar: `PostgresDown`, `DiskUsageHigh/Critical`, `DiskWillFillIn24h`, `PostgresWalArchivingFailing`,
`PostgresWalArchiveStale`.

**Disk to'lmoqda:**
1. Nima egallayapti: `df -h /var/lib/docker`, `docker system df`,
   `dc exec postgres du -sh /var/lib/postgresql/data/pgdata/{base,pg_wal}`.
2. **`pg_wal` katta** → deyarli har doim WAL arxivlash ishlamayapti (R2 kaliti, tarmoq, egress):
   `dc logs --tail 50 postgres | grep -i archive`, `dc exec postgres psql -U postgres -c "select * from pg_stat_archiver"`.
   Sababni tuzating (kalit/endpoint) — arxivlash tiklangach WAL o'zi tozalanadi. **`pg_wal` dan fayllarni qo'lda
   o'chirmang!** Favqulodda (disk 98%+, R2 soatlab ishlamaydi): `WALG_ARCHIVE_DISABLED=true` (sirlar) → `deploy.sh up`
   — PITR uzilishini qabul qilasiz; arxivlash tiklangach `false` qiling va darhol `backup-now.sh`.
3. Docker loglari/image'lar: `docker image prune -af --filter until=168h` (umumiy serverda EMAS — faqat Zornavo image'lari, docs/DEPLOY-SHARED-SERVER.md → "Disk va CPU himoyasi"), `journalctl --vacuum-size=500M`.
4. Jadval o'sishi: `select relname, pg_size_pretty(pg_total_relation_size(oid)) from pg_class order by
   pg_total_relation_size(oid) desc limit 15` — `play_events` eski partitsiyalari (retention vazifasi ishlaganmi?
   `zornavo_retention_rows_total`), `sms_logs`, `audit_logs`.
5. Uzoq muddat: afzal.cloud'da diskni kengaytirish (volume resize → `resize2fs`), yoki DB alohida serverga
   (`infra/README.md` → 9-bo'lim).

**PostgreSQL ishlamaydi:**
1. `dc ps postgres`, `dc logs --tail 100 postgres`. `PANIC: could not write ... No space left` → yuqoridagi disk qadamlari,
   keyin `dc up -d postgres`.
2. `database system was interrupted` + recovery → kuting (WAL replay), `dc logs -f postgres`.
3. Ma'lumot fayllari buzilgan (checksum xatosi, `invalid page`) → ishlayotganini to'xtating va **PITR yangi volume'ga**
   ([backup-restore.md](backup-restore.md) 4.1/4.2). Buzilgan volume'ni o'chirmang (tahlil uchun).

## Redis down

Ogohlantirishlar: `RedisDown`, `RedisMemoryHigh`, `RedisAofFailing`, `TargetDown{job="redis"}`.

Ta'sir: BullMQ navbatlari to'xtaydi (yuklash, transkodlash, bildirishnomalar, royalti), rate limit, sessiya bekor
qilish keshi — API **fail closed**: tokenni bekor qilish so'rovlari `503 REVOCATION_UNAVAILABLE`, tekshiruv DB'ga
tushadi (sekinlashadi).

1. `dc ps redis`, `dc logs --tail 100 redis`. `dc restart redis` (AOF'dan tiklanadi, `appendfsync everysec` — ≤ 1 s).
2. `MISCONF ... RDB` / AOF xatosi → disk (yuqoriga qarang). `OOM command not allowed` (noeviction, 2 GB) →
   navbatlarda katta backlog yoki tugagan vazifalar tozalanmayapti: `dc exec redis redis-cli -a "$REDIS_PASSWORD"
   --no-auth-warning info memory`, `--bigkeys`. Vaqtincha `maxmemory` ni oshiring (`redis.conf`, `deploy.sh up`).
3. AOF buzilgan (`Bad file format reading the append only file`): `dc run --rm --entrypoint redis-check-aof redis
   --fix /data/appendonlydir/<fayl>.incr.aof` (avval volume nusxasi).
4. Redis ma'lumoti yo'qolsa (yangi volume): worker qayta ishga tushganda takroriy vazifalarni ro'yxatdan o'tkazadi
   (`dc restart worker`). Yo'qolgan bir martalik vazifalar: admin → Ops → Navbatlar / Failed jobs; media
   `processing` holatida qolgan asset'lar — admin → Media → qayta ishlash; to'lov holati provayder webhook'lari va
   provayder kabinetidagi qayta yuborish orqali tiklanadi.

## Navbat tiqilishi

Ogohlantirishlar: `QueueBacklogHigh/Critical`, `QueueStalled`, `DeadLetterJobs`, `DeadLetterQueueGrowing`,
`WorkerJobFailureRateHigh`, `WorkerDown`.

1. Grafana → "Worker navbatlari" va "Worker vazifalari/s". Admin → Ops → Navbatlar (`GET /admin/queues`).
2. `WorkerDown` / `QueueStalled`: `dc ps worker`, `dc logs --tail 200 worker`. Sirlarda `WORKER_ENABLED=true`mi?
   Redis ishlayaptimi? `dc restart worker`.
3. Backlog o'smoqda, worker ishlayapti → sig'im: `WORKER_CONCURRENCY`/`WORKER_MEDIA_CONCURRENCY` yoki
   qo'shimcha worker ([scaling.md](scaling.md#worker)). Media navbati — FFmpeg CPU; bitta katta yuklash to'lqini
   odatiy (kuzating).
4. Xatolar (`failed|retry` ulushi yuqori): Loki `{service="worker"} | json | level >= 50`; tashqi xizmat (R2, SMTP,
   SMS, Meili) ishlamasa — o'sha xizmat tiklanguncha kuting, BullMQ qayta urinadi.
5. **Dead-letter** (`dead-letter` navbati, iste'molchisi yo'q — odam ko'radi): admin → Ops → Failed jobs
   (`GET /admin/failedJobs`), sababni tuzatgach `POST /admin/failedJobs/:id/retry` (audit yoziladi). Qaytarib
   bo'lmaydigan (`UnrecoverableError`) vazifalarni (buzuq fayl, mavjud bo'lmagan yozuv) qayta yubormang.

## SMS provayder

Ogohlantirishlar: `SmsProviderFailing`, `SmsAllProvidersFailing`, `SmsBudget80Percent`, `SmsBudgetExhausted`,
`SmsProviderConfigAlert`, `SmsWebhookRejected`. Batafsil: `docs/SMS.md`.

**Failover avtomatik:** `SmsService` `settings.sms_providers_order` (bo'sh bo'lsa env `SMS_PROVIDERS`) tartibida
sinaydi; 429/5xx/timeout/401/403 → keyingi provayder. Bitta provayder ishlamasa foydalanuvchi sezmasligi kerak.

1. Qaysi provayder: Grafana "SMS urinishlari/s" yoki admin → Ops → SMS (`GET /admin/sms`).
2. **Provayderni vaqtincha chiqarish** (har urinishda timeout kutmaslik uchun): admin → Sozlamalar →
   `sms_providers_order` dan olib tashlang, masalan `["playmobile","onlinegroup"]` (four-eyes: ikkinchi super admin
   tasdiqlaydi). Provayder tiklangach qaytaring.
3. `onlinegroup_auth`/`onlinegroup_forbidden`/401 → kalit muddati o'tgan yoki IP ruxsati: admin → Integratsiyalar →
   `sms.onlinegroup` → "Test"; yangi kalit → [secret-rotation.md](secret-rotation.md#3-provayder-kalitlari-admin-seyfi).
4. **Hammasi ishlamayapti** (SEV2: yangi foydalanuvchilar kira olmaydi): provayderlar holat sahifalari; serverdan
   egress (`dc exec api node -e "fetch('https://notify.eskiz.uz').then(r=>console.log(r.status))"`); budjet
   (`SmsBudgetExhausted`). Foydalanuvchilarga muqobil kirish: Google/Telegram/email (mavjud akkauntlar).
5. **Budjet:** `SmsBudget80Percent` → `zornavo_sms_attempts_total` o'sishi normalmi (marketing kampaniya) yoki OTP
   hujumi (bitta prefiks/IP'dan ko'p so'rov — `otp_captcha_mode`, `otp_limits`, Cloudflare WAF rate limit `/auth/*`).
   Hujum bo'lsa budjetni oshirmang — captcha'ni `always` qiling. Haqiqiy o'sish bo'lsa `sms_daily_budget` ni oshiring
   (four-eyes).
6. Webhook rad etilmoqda (`SmsWebhookRejected{reason}`) → `ONLINEGROUP_WEBHOOK_SECRET` / IP ro'yxati mosligi;
   webhook manzili: `https://api.zornavo.com/webhooks/sms/onlinegroup`.

## SMTP (email)

Ogohlantirish: `WorkerSmtpNotReady` (`zornavo_worker_smtp_ready == 0`, `state` yorlig'i: `unconfigured` | `unreachable`).
Worker productionda `MAIL_TRANSPORT=queue` bo'lsa ishga tushishda va har 5 daqiqada SMTP sozlamasini tekshiradi;
yiqilmaydi — `GET :9464/health` → `"status":"degraded"`, `smtp.missing` da yetishmayotgan maydon NOMLARI.

1. `unconfigured`: admin → Integratsiyalar → `email.smtp` (host, port, user, password; `from` ixtiyoriy) yoki
   `SMTP_*` env. Seyfga kiritilgach 5 daqiqa ichida o'zi tiklanadi (worker qayta ishga tushirish shart emas).
2. `unreachable`: provayder holati, parol muddati, egress (587/465 port) va TLS; admin panelda "Tekshirish" tugmasi.
3. Kutayotgan xatlar `mail` navbatida qayta uriniladi (5 urinish); tugaganlari dead-letter'da — tiklangach qayta yuboring.

## ClamAV imzolari

Ogohlantirish: `WorkerClamavDbStale` (faqat `CLAMAV_MODE=ondemand`, docs/CLAMAV.md) — worker ichidagi imzo bazasi
3 kundan eski. Skan to'xtamaydi (har fayl tekshiriladi), lekin yangi imzolarsiz; worker `/health` → `"status":"degraded"`,
`clamav.dbAgeHours`.

1. Loglar: `docker compose logs worker | grep -E "freshclam|ClamAV"` — `freshclam muvaffaqiyatsiz` sababi.
2. Egress: worker `egress` tarmog'ida bo'lishi va `database.clamav.net` (HTTPS) ochiq bo'lishi kerak. CDN 429 (cool-down)
   bo'lsa — freshclam o'zi kutadi; qo'lda tez-tez ishga tushirmang (soatiga bir martadan ko'p emas).
3. Volume: `worker-clamav-db` (`/var/lib/clamav`) yoziladimi (egasi uid 1000). Lock qolib ketgan bo'lsa
   (`.zornavo-freshclam.lock`, 25 daqiqadan eski) — keyingi urinishda o'zi o'chiriladi.
4. Vaqtincha: `CLAMAV_MODE=daemon` + `deploy.sh <env> up` (doimiy `clamav` konteyneri, o'z freshclam'i bilan).

## To'lov webhook'lari

Ogohlantirishlar: `PaymentWebhook5xx` (critical), `PaymentWebhookAuthFailures`.
Manzillar: `https://api.zornavo.com/billing/webhooks/{payme,click/prepare,click/complete,uzum/<check|create|confirm|reverse|status>,octo}`.

1. **5xx** — provayder qayta yuboradi (Payme/Click o'z jadvali bo'yicha), lekin to'lov "to'landi" holatiga o'tmaydi.
   Loki: `{service="api"} |= "billing/webhooks"`; DB: `select provider, event_type, signature_valid, error, created_at from
   payment_events order by created_at desc limit 20`.
   Odatiy sabab: deploydan keyin regressiya → rollback; DB/Redis nosozligi → tegishli bo'lim.
2. **401/403** — imzo/parol/IP mos emas: merchant kaliti yaqinda almashtirilganmi (admin → Integratsiyalar →
   `payments.*`, four-eyes tasdiqlanganmi)? Provayder IP ro'yxati o'zgarganmi? Cloudflare WAF provayder IP'larini
   bloklamayaptimi (Security → Events)? Hujum bo'lsa — rad etish to'g'ri, faqat kuzating.
3. Tiklangandan keyin: provayder kabinetida muvaffaqiyatsiz callback'larni qayta yuborish (Payme — "Повторить",
   Click — merchant kabineti), so'ng admin → Billing'da `pending` to'lovlarni tekshiring; foydalanuvchi
   to'lagan, lekin obuna faollashmagan holatlar uchun qo'llab-quvvatlash orqali qo'lda faollashtirish (audit bilan).
4. Provayder tomonda nosozlik: obuna sahifasida o'sha usulni vaqtincha yashiring (feature flag) — boshqa usullar ishlaydi.

## R2 ishlamaydi

Belgilar: yuklash (presigned PUT) xatolari, `cdn.zornavo.com` 5xx, worker `S3`/`NoSuchBucket`/timeout xatolari,
`PostgresWalArchivingFailing`, `BackupRunFailed`. Cloudflare status: `https://www.cloudflarestatus.com`.

1. **Tinglash:** HLS segmentlari Cloudflare keshidan berilishda davom etadi (mashhur treklar); kesh bo'lmagan treklar
   ishlamaydi — foydalanuvchiga ko'rsatiladigan xato matni klientda bor. Qo'shimcha harakat kerak emas.
2. **Yuklash/transkodlash:** to'xtaydi; navbatlar to'planadi va R2 qaytgach BullMQ qayta urinadi. Uzoq davom etsa
   studio'da e'lon (admin → banner/flag).
3. **WAL arxivlash:** `pg_wal` o'sadi → disk monitoring ([DB to'ldi](#db-toldi--ishlamaydi) 2-qadam). Ikkinchi
   provayderda soatlik WAL nusxasi bor (RPO ≤ 1 soat).
4. **Ko'p soatlik/regional uzilish:** media uchun ikkinchi provayderdagi shifrlangan nusxa (`media-crypt/originals`)
   faqat tiklash uchun (HLS'ni qayta yaratish kerak) — real vaqtda failover yo'q. Qaror egasi bilan.
5. Tiklangach: `dc exec backup backup-now.sh`, `sync-secondary.sh all`, navbatlar bo'shashini kuzating.

## Sertifikat / Cloudflare

- `TraefikCertExpiringSoon` (origin): Cloudflare Origin CA (15 yil) yoki Let's Encrypt (Traefik avtomatik yangilaydi —
  `dc logs traefik | grep -i acme`, `CF_DNS_API_TOKEN` amal qiladimi).
- Edge sertifikati — Cloudflare Universal SSL (avtomatik). Uptime Kuma'da `https://zornavo.com` monitorida
  "Certificate expiry notification" yoqilgan bo'lsin.
- 526 (invalid origin cert) → `infra/prod/traefik/certs/origin.pem` muddati/zonasi.

## Hodisadan keyin

- [ ] Ogohlantirish yopildi, Grafana normal, navbatlar bo'shadi
- [ ] Ma'lumotlar yaxlitligi (to'lovlar, obunalar, royalti davri) tekshirildi
- [ ] Kerak bo'lsa `backup-now.sh` (PITR/tiklashdan keyin — majburiy)
- [ ] Post-mortem (SEV1/SEV2): xronologiya, sabab, nima yordam berdi, harakatlar (egasi + muddat), runbook yangilandi
