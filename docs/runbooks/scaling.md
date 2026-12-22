# Runbook: kengaytirish (scaling)

Arxitektura bosqichlari (DB alohida server, read replica, alohida worker, bir nechta app server): `infra/README.md` →
9-bo'lim. Bu hujjat — tezkor sozlamalar va hisob-kitob.

## Signallar

| Belgi | Ogohlantirish / panel | Birinchi qadam |
| --- | --- | --- |
| API CPU, event loop lag, p95/p99 o'sishi | `ApiEventLoopLagHigh`, `HighLatencyP95`, Grafana "Konteyner CPU" | API replikalari |
| Navbatlar o'smoqda, worker CPU 100% | `QueueBacklogHigh`, "Worker navbatlari" | worker concurrency / instansiya |
| PgBouncer `cl_waiting` > 0, `PostgresTooManyConnections` | `show pools`, "PostgreSQL ulanishlar" | pool hajmi (pastda) |
| Host RAM > 90%, swap | `HighMemoryUsage` | konteyner limitlari / server |
| Disk 24 soatda to'ladi | `DiskWillFillIn24h` | [incident-response → DB to'ldi](incident-response.md#db-toldi--ishlamaydi) |

## API replikalari

Bitta serverda: sirlarda `API_REPLICAS` (standart 2) → `./deploy.sh production up`. Traefik barcha replikalarni
healthcheck bilan avtomatik load-balance qiladi, Prometheus `dns_sd` orqali har birini scrape qiladi. Sessiya/JWT
Redis va DB'da — "sticky" kerak emas.

```bash
infra/prod/secrets.sh edit production   # API_REPLICAS=4
./deploy.sh production up
dc ps api                                # 4 ta healthy
```

Har replika: `cpus`/`memory` limiti `docker-compose.yml` → `api.deploy.resources`; Node.js bitta yadroni yaxshi ishlatadi —
replikalar soni ≈ API uchun ajratilgan vCPU soni. Har replika PgBouncer'ga `connection_limit=10` (Prisma pool) ochadi.

## Worker

- Bitta instansiya ichida: `WORKER_CONCURRENCY` (umumiy navbatlar), `WORKER_MEDIA_CONCURRENCY` (FFmpeg; har biri
  ~1–2 vCPU va `/work` da fayl hajmicha disk) → `deploy.sh up`.
- Qo'shimcha instansiya / alohida server: `WORKER_QUEUES` bilan navbatlarni bo'lish (masalan media serverida
  `WORKER_QUEUES=media-processing`, asosiy serverda qolganlari). Takroriy (scheduler) vazifalar faqat bitta instansiyada:
  qolganlarida `WORKER_SCHEDULER_ENABLED=false`. Partitsiya/retention vazifasi (`maintenance`) — `WORKER_MIGRATE_DATABASE_URL`
  berilgan instansiyaga (`.env.prod.example` izohlari).
- Bir serverda bir nechta worker: `dc up -d --scale worker=2 --no-recreate` (vaqtincha; doimiy bo'lsa compose'da `replicas`).

## PgBouncer

`infra/prod/pgbouncer/pgbouncer.ini`: `pool_mode = transaction`, `default_pool_size = 40`, `reserve_pool_size = 10`,
`max_db_connections = 150`, `max_client_conn = 2000`; `zornavo_migrate` — session, 3/5. PostgreSQL `max_connections = 200`.

Hisob: **server ulanishlari** = `max_db_connections` (150) + migratsiya (5) + backup/exporter/admin (~10) < 200.
**Klient ulanishlari** = API replikalari × 10 + worker instansiyalari × (Prisma `connection_limit`, standart 10) ≪ 2000.

- `show pools` da `cl_waiting` uzoq vaqt > 0 va `sv_active` = `default_pool_size` → avval sekin so'rovlarni toping
  ([incident-response → API sekin](incident-response.md#api-sekin)); haqiqatan sig'im yetmasa `default_pool_size` ni
  oshiring (60), `max_db_connections` va `postgresql.conf` dagi `max_connections` ni mos ravishda (`max_connections`
  o'zgarishi postgres restart talab qiladi; har ulanish ~10 MB RAM + `work_mem`).
- Ko'p ulanish CPU'ni ko'paytirmaydi: PG uchun foydali faol ulanishlar ≈ 2–4 × vCPU. 6 vCPU DB uchun 40–60 faol yetarli.
- O'zgartirish: `pgbouncer.ini` → commit → `deploy.sh up` (pgbouncer qayta yuklanadi, transaction pool'da klientlar sezmaydi).

```bash
# stats_users = zornavo_exporter (SHOW buyruqlari; admin_users = postgres auth_query orqali kira olmaydi — ataylab)
dc exec postgres sh -c 'PGPASSWORD="$(cat /run/secrets/pg_exporter_password)" \
  psql -h pgbouncer -p 6432 -U zornavo_exporter pgbouncer -c "show pools" -c "show stats"'
```

## PostgreSQL

- Xotira: `postgresql.conf` (`shared_buffers` ≈ 25% RAM, `effective_cache_size` ≈ 70%, `work_mem` ehtiyotkorlik bilan)
  va `compose.db.yml` → `postgres.deploy.resources.limits.memory` bir-biriga mos bo'lsin.
- O'qish yuklamasi: read replica (`infra/README.md` 9-bo'lim, 2-qadam), analitika `zornavo_readonly` bilan replikaga.
- `play_events` o'sishi: oylik partitsiyalar; eski partitsiyalarni arxivlash/`DETACH` (retention sozlamasi), uzoq
  muddatda ClickHouse.

## Redis

`maxmemory 2gb`, `noeviction` (navbat ma'lumotini yo'qotmaslik uchun). `RedisMemoryHigh` → avval tugagan vazifalar
tozalanayotganini (`removeOnComplete`) va backlogni tekshiring; keyin `maxmemory` (+ konteyner limiti) ni oshiring.

## Server darajasi

1. Vertikal: afzal.cloud'da tarif oshirish (qisqa reboot; avval `backup-now.sh`).
2. DB alohida server → worker alohida → bir nechta app server + Cloudflare Load Balancing (`infra/README.md` 9-bo'lim).
