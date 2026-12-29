# Zornavo — infratuzilma

Bu papka production serverni ko'tarish, deploy, backup va monitoring uchun hamma narsani o'z ichiga oladi.
Xavfsizlik siyosati, kalitlarni saqlash va hodisalarga javob: [`SECURITY.md`](SECURITY.md).

| Papka | Nima |
| --- | --- |
| `dev/` | Lokal ishlab chiqish (PostgreSQL, Redis, Meilisearch, MinIO) |
| `prod/` | Production Docker Compose: Traefik, ilovalar, DB, monitoring; `deploy.sh`, `secrets.sh` |
| `backup/` | `zornavo-pg` image (PostgreSQL 16 + WAL-G + rclone) va backup/restore skriptlari |
| `server/` | Ubuntu 24.04 serverni tayyorlash (`bootstrap.sh`), Cloudflare-only firewall |
| `.sops.yaml` | Shifrlangan muhit fayllari uchun age kalitlari |

---

## 1. Arxitektura

```
Foydalanuvchi ──HTTPS──> Cloudflare (DNS, WAF, DDoS, CDN, Access)
                             │  mTLS (Authenticated Origin Pulls), faqat Cloudflare IP'lari
                             ▼
               afzal.cloud VPS (O'zbekiston), Docker
   ┌──────────────────────────────────────────────────────────────────┐
   │ traefik :80/:443  ── edge (ichki tarmoq) ──> api ×2, web, studio, │
   │                                              admin, grafana, kuma │
   │ api, worker ── backend ──> redis, meilisearch, pgbouncer          │
   │ pgbouncer ── db ──> postgres  <── backup (WAL-G, rclone, cron)    │
   │ prometheus, alertmanager, loki, alloy, exporter'lar ── monitoring │
   └──────────────────────────────────────────────────────────────────┘
          │ egress (faqat kerakli xizmatlar): R2, S3/B2, SMS, Telegram
          ▼
   Cloudflare R2: zornavo-originals | zornavo-media (cdn.zornavo.com) | zornavo-uploads | zornavo-backups
   Ikkinchi provayder (AWS S3 / Backblaze B2): WAL-G nusxasi + asl media (shifrlangan)
```

- **Hostga faqat Traefik** 80/443 portlarini ochadi. PostgreSQL, Redis, Meilisearch, monitoring — faqat ichki
  Docker tarmoqlarida (`internal: true`, internetga chiqish ham yo'q). Tashqariga chiqishi kerak bo'lganlar
  alohida `egress` tarmog'ida.
- Audio/video/rasmlar serverdan o'tmaydi: kabinetlar R2'ga imzolangan havola bilan yuklaydi, tinglovchilar
  `cdn.zornavo.com` (R2 custom domain) orqali oladi.
- Barcha konteynerlar: `no-new-privileges`, `cap_drop: ALL`, iloji boricha `read_only` root FS + `tmpfs`,
  resurs limitlari, healthcheck, `restart: unless-stopped`, log rotatsiyasi.

### Compose fayllari

| Fayl | Xizmatlar | Qayerda |
| --- | --- | --- |
| `prod/docker-compose.yml` | socket-proxy, traefik, api (2 replika), worker (`--profile worker`), web, studio, admin, redis, meilisearch | App server |
| `prod/compose.db.yml` | postgres, pgbouncer, backup, postgres-exporter | DB server (boshida — o'sha bitta server) |
| `prod/compose.monitoring.yml` | prometheus, alertmanager, grafana, loki, alloy, node-exporter, cadvisor, redis-exporter, uptime-kuma | App server |
| `prod/compose.db-host.yml` | DB alohida bo'lganda pgbouncer/exporter portlarini xususiy IP'da ochadi | Faqat DB server |

`deploy.sh` rolga qarab fayllarni o'zi tanlaydi: `ZORNAVO_ROLE=all` (standart, bitta server), `app` yoki `db`.

### Domenlar va router'lar

| Host | Xizmat | Qo'shimcha himoya |
| --- | --- | --- |
| `zornavo.com` | web :3000 | — |
| `www.zornavo.com` | → `zornavo.com` (301) | — |
| `api.zornavo.com` | api :4000 | rate limit (umumiy 30 r/s, `/auth/*` 10 r/min, IP = `CF-Connecting-IP`), body 10 MB |
| `artist.zornavo.com`, `leybl.zornavo.com` | studio :3001 | noindex |
| `label.zornavo.com` | → `leybl.zornavo.com` (301) | — |
| `admin.zornavo.com` | admin :3002 | Cloudflare Access + `ADMIN_ALLOWLIST` (ixtiyoriy) + ilovada 2FA (ixtiyoriy) |
| `grafana.zornavo.com`, `status.zornavo.com` | Grafana, Uptime Kuma | Cloudflare Access + allowlist |
| `cdn.zornavo.com` | R2 `zornavo-media` (server emas) | Cloudflare cache, token (5-bo'lim) |
| `adv.zornavo.com` | keyingi bosqich | — |

### Ilovalar uchun kelishuv (apps/* Dockerfile mualliflari uchun)

- Image: `apps/<nom>/Dockerfile`, build konteksti — repo ildizi. CI `ghcr.io/<owner>/zornavo-<nom>:<git-sha>` qiladi.
- **`USER` root bo'lmasin** (CI tekshiradi). Root FS faqat o'qish uchun: yoziladigan joylar — `/tmp` va
  Next.js uchun `/app/apps/<nom>/.next/cache` (tmpfs).
- API: `GET /health` (200), `GET /metrics` (Prometheus, ixtiyoriy lekin tavsiya), port 4000. Haqiqiy klient IP —
  `CF-Connecting-IP` sarlavhasi (Traefik faqat Cloudflare'dan kelganini qabul qiladi).
- Runtime API image'ida Prisma CLI yo'q. Migratsiya alohida image'dan: `apps/api/Dockerfile --target migrate` →
  `zornavo-api-migrate:<git-sha>` (CI yig'adi). deploy.sh compose `migrate` servisi (profile `migrate`) orqali
  `MIGRATE_CMD` (standart `sh scripts/migrate.sh`) ni `zornavo_migrator` roli bilan, `MIGRATE_DATABASE_URL` berib
  ishga tushiradi. Ilova `DATABASE_URL` PgBouncer (transaction rejimi) orqali.
- API `/metrics` va `/health/details` faqat `METRICS_TOKEN` (≥ 32 belgi) Bearer bilan; Prometheus secret fayldan yuboradi.
- Next.js: `output: "standalone"`, `HOSTNAME=0.0.0.0`, server tomonda API'ga `API_INTERNAL_URL=http://api:4000`.
- Worker: Prometheus metrikalari 9464-portda, FFmpeg vaqtinchalik fayllari `WORK_DIR=/work`.

---

## 2. Serverni birinchi marta sozlash

> **Server boshqa loyiha bilan umumiy bo'lsa** (80/443 band, masalan Docker'dagi Caddy): bu bo'lim o'rniga
> `docs/DEPLOY-SHARED-SERVER.md` (edge rejimi `ZORNAVO_EDGE=caddy`, kichik server preset'i `ZORNAVO_PRESET=small`).

**Kerak:** afzal.cloud'da Ubuntu 24.04 VPS (16 vCPU / 32 GB / NVMe), root kirish, o'zingizning SSH kalitingiz
(`ssh-keygen -t ed25519`), GitHub Actions uchun alohida deploy kaliti.

1. **Deploy kaliti** (lokal kompyuterda): `ssh-keygen -t ed25519 -f zornavo-deploy -C github-actions-deploy -N ""`
2. **Serverga skriptlarni nusxalash va bootstrap:**
   ```bash
   scp -r infra/server root@<IP>:/root/zornavo-server
   ssh root@<IP>
   DEPLOY_SSH_KEYS="$(cat <<'K'
   ssh-ed25519 AAAA...siz@kompyuter
   ssh-ed25519 AAAA...github-actions-deploy
   K
   )" SSH_PORT=2222 CF_ONLY=true /root/zornavo-server/bootstrap.sh
   ```
   Skript: `deploy` foydalanuvchisi, SSH (faqat kalit, root yo'q, ixtiyoriy nostandart port), ufw, fail2ban,
   unattended-upgrades (faqat xavfsizlik), auditd, Docker Engine + compose, swap, sysctl, chrony (UTC),
   journald/logrotate, THP o'chirish, `/run/zornavo` (tmpfs) va server **age kaliti** (`/etc/zornavo/age.key`).
   Oxirida server age public kalitini chiqaradi.
3. **Yangi terminalda** `ssh -p 2222 deploy@<IP>` bilan kirishni tekshiring. Shundan keyingina root sessiyani yoping.
4. **age kalitlari va sirlar** (lokal kompyuterda, [SECURITY.md](SECURITY.md) — "Sirlar"):
   - `infra/.sops.yaml` dagi namunalarni server public kaliti va egasining offline kaliti bilan almashtiring
     (pastdagi "age kalitlari" bo'limi). Namuna kalitlar turganda `secrets.sh` (va u orqali `deploy.sh render`)
     ishlamaydi — `XATO: namuna yoki noto'g'ri age kaliti` bilan to'xtaydi (SEC2-N08).
   - `cp infra/prod/.env.prod.example /tmp/production.env`, qiymatlarni to'ldiring (`openssl rand -hex 32`).
   - `infra/prod/secrets.sh encrypt production /tmp/production.env && shred -u /tmp/production.env`
   - `infra/prod/secrets.sh check production`, so'ng `infra/prod/secrets/production.env.sops` ni commit qiling.
   <a id="age-keys"></a>**age kalitlari** (repo'da haqiqiy kalitlar yo'q — ularni faqat loyiha egasi yaratadi):
   ```bash
   # 1) Egasining offline kaliti — ishonchli kompyuterda, bir marta:
   age-keygen -o zornavo-owner.agekey     # stderr: "Public key: age1..." — shu public kalitni oling
   #    Faylning o'zi (AGE-SECRET-KEY-1...) — parol menejeri + seyfdagi qog'oz; git'ga HECH QACHON qo'yilmaydi.
   # 2) Server kaliti — bootstrap.sh /etc/zornavo/age.key ni yaratadi va public kalitini chiqaradi.
   #    Qayta ko'rish: sudo age-keygen -y /etc/zornavo/age.key
   # 3) infra/.sops.yaml: tegishli muhit qoidasidagi `age:` ro'yxatiga ikkala public kalitni (vergul bilan) yozing.
   #    Format: "age1" + 58 ta kichik harf/raqam (bech32). staging va production uchun alohida server kaliti.
   # 4) Tekshirish: infra/prod/secrets.sh check production
   # Kalit almashtirilsa: sops --config infra/.sops.yaml updatekeys infra/prod/secrets/production.env.sops
   ```
5. **TLS** (Cloudflare → SSL/TLS → Origin Server → Create Certificate, RSA yoki ECC, `zornavo.com, *.zornavo.com`, 15 yil):
   ```bash
   # serverda (deploy):
   mkdir -p /opt/zornavo/infra/prod/traefik/certs && cd $_
   nano origin.pem   # sertifikat
   nano origin.key   # yopiq kalit
   chmod 600 origin.key
   /opt/zornavo/infra/server/fetch-origin-pull-ca.sh   # Authenticated Origin Pulls CA (barmoq izi tekshiriladi)
   ```
   *Muqobil:* `TLS_MODE=letsencrypt` + `CF_DNS_API_TOKEN` (Zone → DNS → Edit, faqat zornavo.com). Traefik
   `*.zornavo.com` wildcard sertifikatini DNS-01 orqali oladi. Har ikki rejimda ham Cloudflare SSL rejimi **Full (strict)**.
6. **GitHub sozlamalari** (6-bo'lim) va birinchi deploy: Actions → Deploy → Run workflow → `production`.
   Yoki qo'lda: `ssh deploy@<IP> /opt/zornavo/infra/prod/deploy.sh production deploy <git-sha>`.
7. **Uptime Kuma** (`status.zornavo.com`) — birinchi kirishda admin yarating, monitorlar: `https://zornavo.com`,
   `https://api.zornavo.com/health`, `https://artist.zornavo.com`, `https://leybl.zornavo.com`,
   `https://admin.zornavo.com`, `https://cdn.zornavo.com/<test-fayl>`; bildirishnoma — Telegram.
8. **Backup'ni tekshirish:** `docker compose ... exec backup backup-now.sh`, so'ng
   `docker compose ... exec backup verify-restore.sh primary` (7-bo'lim).

> Reboot'dan keyin: `zornavo-secrets@production.service` sirlarni Docker'dan oldin `/run/zornavo` ga qayta
> chiqaradi, `zornavo-cloudflare-firewall.service` esa DOCKER-USER qoidalarini tiklaydi.

---

## 3. Cloudflare

### DNS yozuvlari (`zornavo.com` zonasi)

| Tur | Nom | Qiymat | Proxy |
| --- | --- | --- | --- |
| A | `@` | `<server IP>` | Proxied (to'q sariq) |
| A | `www` | `<server IP>` | Proxied |
| A | `api` | `<server IP>` | Proxied |
| A | `artist` | `<server IP>` | Proxied |
| A | `leybl` | `<server IP>` | Proxied |
| A | `label` | `<server IP>` | Proxied |
| A | `admin` | `<server IP>` | Proxied |
| A | `grafana` | `<server IP>` | Proxied |
| A | `status` | `<server IP>` | Proxied |
| (R2) | `cdn` | R2 custom domain (R2 → bucket → Settings → Custom Domains) — yozuvni Cloudflare o'zi yaratadi | Proxied |
| A | `staging`, `api.staging` ... | staging server (agar bo'lsa) | Proxied |
| TXT/MX | email | pochta provayderi (SPF, DKIM, DMARC `p=reject`) | — |

Hech qachon "DNS only" (kulrang) yozuv bilan server IP'sini oshkor qilmang. IP oshkor bo'lgan bo'lsa ham origin
faqat Cloudflare IP'lari va AOP sertifikatini qabul qiladi.

### SSL/TLS va origin himoyasi

- SSL/TLS mode: **Full (strict)**; Edge Certificates: Always Use HTTPS — on, Minimum TLS — **1.2**, TLS 1.3 — on,
  HSTS — barcha subdomenlar ishlaganiga ishonch hosil qilgach yoqing (`max-age=63072000; includeSubDomains; preload`).
- **Authenticated Origin Pulls** (SSL/TLS → Origin Server) — **on** (global sertifikat). Traefik `RequireAndVerifyClientCert`
  bilan sozlangan: AOP o'chirilsa sayt ishlamaydi (bu ataylab). Zonaga xos AOP sertifikatiga o'tish yanada kuchli (ixtiyoriy).
- Firewall: serverda 80/443 faqat Cloudflare IP'lari (`server/cloudflare-ips.sh`, haftalik yangilanadi).
- Cloudflare IP ro'yxati o'zgarsa: `server/cloudflare-ips.sh write-traefik infra/prod/traefik/traefik.yml infra/prod/traefik/dynamic/cloudflare.yml` → commit.

### WAF, botlar, rate limiting

- **Managed rules:** Cloudflare Managed Ruleset (Free rejada — "Free Managed Ruleset"; Pro+ da to'liq va OWASP Core).
- **Bot Fight Mode:** ehtiyot bo'ling — Free rejadagi Bot Fight Mode path bo'yicha istisno qilib bo'lmaydi va mobil
  ilovaning `api.zornavo.com` so'rovlarini bloklashi mumkin. Tavsiya: Pro rejada **Super Bot Fight Mode**
  ("Definitely automated" → Block, "Verified bots" → Allow) va `api.zornavo.com` uchun skip qoidasi; yoki BFM o'rniga
  quyidagi custom qoidalar.
- **Custom WAF qoidalari** (Security → WAF → Custom rules):
  1. `(http.host eq "admin.zornavo.com" and not ip.geoip.country in {"UZ"})` → Managed Challenge (Access'ga qo'shimcha).
  2. `(http.request.uri.path contains "/.env" or http.request.uri.path contains "/wp-")` → Block.
  3. `(http.host eq "api.zornavo.com" and http.request.method eq "TRACE")` → Block.
- **Rate limiting rules** (Security → WAF → Rate limiting rules):
  - `api.zornavo.com` + `starts_with(http.request.uri.path, "/auth/")` — IP bo'yicha 10 so'rov / 1 daqiqa → Block 10 daqiqa
    (Free rejada 1 ta qoida va 10 s davr; Pro'da moslashuvchan). SMS-bombing'ga qarshi asosiy himoya API ichida
    (raqam + IP), Traefik `auth-ratelimit` — ikkinchi qatlam, bu — uchinchi.
  - `api.zornavo.com` umumiy: 600 so'rov / 1 daqiqa / IP → Managed Challenge.
- **DDoS:** HTTP DDoS Attack Protection — standart (High sensitivity), "Under Attack" rejimi favqulodda holat uchun.

### Cloudflare Access (Zero Trust) — admin.zornavo.com

Zero Trust → Access → Applications → Add → Self-hosted:
- Domenlar: `admin.zornavo.com`, `grafana.zornavo.com`, `status.zornavo.com`.
- Identity provider: Google Workspace/Google (2FA majburiy) yoki One-time PIN (faqat ruxsat etilgan email'lar).
- Policy: **Allow** — `Emails: <admin ro'yxati>`; **Require** — MFA (`Authentication method: mfa`); session 12 soat.
- Bu ilovadagi 2FA'ga **qo'shimcha** qatlam: Access'dan o'tmagan so'rov serverga umuman yetib bormaydi.
- `api.zornavo.com` Access ortida emas (mobil ilova va web undan foydalanadi); admin API endpointlari API ichida
  rol + step-up (parol yoki 2FA kod) bilan himoyalanadi; 2FA'ni har bir admin o'zi yoqadi (Hisob xavfsizligi).

### R2 bucket'lar

R2 → Create bucket (location hint: **Eastern Europe (EEUR)** — O'zbekistonga eng yaqin):

| Bucket | Public | Lifecycle | Lock |
| --- | --- | --- | --- |
| `zornavo-originals` | yo'q | — | ixtiyoriy |
| `zornavo-media` | `cdn.zornavo.com` custom domain | — | — |
| `zornavo-uploads` | yo'q | 7 kundan keyin o'chirish; tugallanmagan multipart — 1 kun | — |
| `zornavo-backups` | yo'q | — | **Bucket lock:** `walg/` — 7 kun, `contracts/` — 5+ yil (yurist bilan) |

R2'da versioning yo'q, shuning uchun bucket lock (retention) + ikkinchi provayderdagi object lock ransomware'ga qarshi
asosiy himoya. `walg/` uchun lock muddati kunlik retention'dan (14 kun) qisqa bo'lishi shart, aks holda WAL-G eski
nusxalarni o'chira olmaydi.

**API tokenlar** (R2 → Manage API tokens, har biri faqat kerakli bucket'larga):

| Token | Ruxsat | Bucket'lar | Kim ishlatadi |
| --- | --- | --- | --- |
| `zornavo-app` | Object Read & Write | originals, media, uploads, backups | api, worker (`APP_R2_*`) |
| `zornavo-backup` | Object Read & Write | backups | postgres (WAL push), backup (`BACKUP_R2_*`) |
| `zornavo-media-ro` | Object Read only | originals, backups | backup (media nusxasi, `MEDIA_R2_RO_*`) |

**CORS — `zornavo-uploads`** (brauzerdan to'g'ridan-to'g'ri yuklash):
```json
[
  {
    "AllowedOrigins": ["https://zornavo.com", "https://www.zornavo.com", "https://artist.zornavo.com", "https://leybl.zornavo.com", "https://admin.zornavo.com"],
    "AllowedMethods": ["PUT", "POST", "GET", "HEAD"],
    "AllowedHeaders": ["content-type", "content-md5", "x-amz-*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```
**CORS — `zornavo-media`** (web pleyer hls.js XHR orqali o'qiydi):
```json
[
  {
    "AllowedOrigins": ["https://zornavo.com", "https://www.zornavo.com", "https://artist.zornavo.com", "https://leybl.zornavo.com", "https://admin.zornavo.com"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["range"],
    "ExposeHeaders": ["Content-Length", "Content-Range", "ETag"],
    "MaxAgeSeconds": 86400
  }
]
```

### cdn.zornavo.com — kesh qoidalari (Caching → Cache Rules)

HLS segmentlari o'zgarmas (yo'l trek/versiya ID'si bilan), playlist'lar esa qisqa muddatli:

| Qoida | Shart | Sozlama |
| --- | --- | --- |
| HLS segmentlar | host `cdn.zornavo.com` va kengaytma `ts`, `m4s`, `aac`, `mp4`, `key` emas | Eligible for cache; Edge TTL **1 yil**; Browser TTL 1 yil; cache key: query string'ni **e'tiborsiz** qoldirish (token har xil bo'lsa ham bitta nusxa) |
| Playlist | kengaytma `m3u8` | Edge TTL 60 s; Browser TTL 0; query string e'tiborsiz |
| Rasmlar | `jpg`, `jpeg`, `png`, `webp`, `avif` | Edge TTL 30 kun; Browser TTL 7 kun |
| Shifrlash kalitlari | `.key` yoki `/keys/` | **Bypass cache** (kalitlar API orqali beriladi, CDN'da bo'lmasligi kerak) |

Qo'shimcha: Tiered Cache (Smart) — on; Polish/Mirage — rasmlar uchun ixtiyoriy.
**Imzolangan havolalar:** R2 custom domain o'zi token tekshirmaydi. Variantlar: (a) Cloudflare WAF
`is_timed_hmac_valid_v0()` qoidasi (Pro+), (b) R2 oldida Cloudflare Worker (HMAC + muddat tekshiradi). Segmentlar AES-128
bilan shifrlangani va kalit faqat API orqali kirgan foydalanuvchiga berilgani uchun asosiy himoya — kalit; token
playlist'lar uchun yetarli. Bu qarorni API/worker bilan kelishish kerak (ochiq savol).

---

## 4. Sirlar (secrets)

To'liq tartib va kalitlar egaligi: [SECURITY.md](SECURITY.md). Qisqacha:

- Barcha production qiymatlari `infra/prod/secrets/<env>.env.sops` da (**sops + age**, git'da faqat shifrlangan holda).
- Server `deploy.sh render` vaqtida ularni `/run/zornavo/<env>/` (tmpfs, RAM) ga chiqaradi; parollar va kalitlar
  konteynerlarga **fayl** (Docker secrets) sifatida beriladi (`/run/secrets/...`), env'da emas.
- Tahrirlash: `infra/prod/secrets.sh edit production` (lokalda, offline age kalit bilan) → commit → deploy.

Muhit o'zgaruvchilari ro'yxati va izohlari: [`prod/.env.prod.example`](prod/.env.prod.example).

---

## 5. Deploy

```
push main ─> CI (build/test/infra) ─> Deploy workflow:
   build (matritsa: api, worker, web, studio, admin, pg) ─> GHCR :<sha> ─> non-root tekshiruvi ─> Trivy (CRITICAL = to'xtash)
   ─> staging (vars.STAGING_ENABLED) ─> production (Environment "Required reviewers" tasdig'i)
        rsync infra/ ─> docker login (job tokeni) ─> deploy.sh production deploy <sha>
            render sirlar ─> pull ─> postgres/pgbouncer ─> prisma migrate deploy ─> navbatma-navbat almashtirish ─> healthcheck'lar
            ─(xato)─> oldingi tag'ga avtomatik rollback + Telegram
        ─> tashqi tekshiruv https://api.zornavo.com/health ─(xato)─> deploy.sh rollback
```

Qo'lda buyruqlar (serverda, `deploy` foydalanuvchisi):

```bash
cd /opt/zornavo/infra/prod
./deploy.sh production status
./deploy.sh production deploy <git-sha>
./deploy.sh production rollback          # oldingi muvaffaqiyatli versiya
./deploy.sh production up                # joriy versiyani qayta ko'tarish (masalan, konfiguratsiya o'zgargandan keyin)

# Istalgan docker compose buyrug'i uchun:
alias dc='docker compose --project-directory /opt/zornavo/infra/prod \
  --env-file /run/zornavo/production/production.env --env-file /opt/zornavo/state/production/image-tag.env \
  -f docker-compose.yml -f compose.db.yml -f compose.monitoring.yml'
dc ps; dc logs -f api; dc exec backup backup-now.sh
```

### Uzilishsiz deploy

`compose up -d` konteynerni avval to'xtatib, keyin yangisini ko'taradi; `web`, `studio`, `admin` (kichik serverda `api` ham)
bitta nusxada bo'lgani uchun sayt ~20–30 s xato berardi. Endi `deploy.sh` (`deploy`, `rollback`, `up`) `api` → `web` →
`studio` → `admin` ni bittadan almashtiradi (`roll_service`):

1. marshrutlar eski konteynerga mahkamlanadi: vaqtinchalik `runtime/traefik/dynamic/zz-roll-<servis>.yml` (konteyner
   yorliqlaridagi router'larning aynan nusxasi, ustuvorligi yuqori);
2. eskisining yonida yangisi ishga tushadi, healthy bo'lishi kutiladi (`HEALTH_TIMEOUT`). Bo'lmasa u o'chiriladi, eskisi
   ishlayveradi va odatdagi rollback xabari keladi;
3. marshrutlar yangisiga o'tadi, eskisi `ROLL_DRAIN_SEC` (5 s) kutib, SIGTERM bilan to'xtaydi (`ROLL_STOP_SEC`, 30 s).

Bilish kerak:

- Deploy har servisga ~20–30 s uzayadi. Bir vaqtda faqat bitta ortiqcha konteyner bo'ladi. Bo'sh xotira yangi nusxaning
  chegarasi + `ROLL_MEMORY_RESERVE_MB` (256) dan kam bo'lsa, o'sha servis eski usulda (qisqa uzilish bilan) almashadi —
  logda "bo'sh xotira yetarli emas". Butunlay o'chirish: `ROLLING_DEPLOY=false ./deploy.sh production up`.
- Eski va yangi API ~1–2 daqiqa birga ishlaydi (web esa yangi API bilan) — "expand → contract" qoidasi shuning uchun ham shart.
- Worker, Redis, Meilisearch, Traefik o'zgargan bo'lsa avvalgidek qayta yaratiladi; Traefik yoki Redis'niki qisqa uzilish.
- `PG_IMAGE_TAG` berilmagan bo'lsa: yangi tegdagi `zornavo-pg` image'i ishlab turgani bilan aynan bir xil bo'lsa postgres
  qayta yaratilmaydi (eski teg `image-tag.env` da qoladi). O'zgargan bo'lsa qayta yaratiladi — API ~10–30 s bazasiz qoladi.
- Deploy o'ldirilsa (`kill -9`, reboot) `zz-roll-*.yml` qolishi mumkin — keyingi `deploy.sh ... up|deploy|render` tozalaydi.
- Sinov (haqiqiy Traefik + soxta ilovalar, yuklama ostida): `infra/ci/rolling-deploy.test.sh` — faqat toza Docker'da.

**Migratsiyalar qaytarilmaydi.** Rollback faqat image'larni qaytaradi, shuning uchun migratsiyalar
"expand → contract" tartibida yoziladi: avval yangi ustun/jadval qo'shiladi (eski kod ham ishlaydi), eski ustun keyingi
relizda olib tashlanadi.

Worker tayyor bo'lganda: sirlarda `WORKER_ENABLED=true` → deploy.

---

## 6. GitHub sozlamalari

**Settings → Environments:**

| Environment | Himoya | Secrets | Variables |
| --- | --- | --- | --- |
| `production` | **Required reviewers** (kamida 1, o'zingiz deploy qila olmaysiz — "Prevent self-review"), Deployment branches: faqat `main` | `SSH_HOST`, `SSH_PORT`, `SSH_USER`, `SSH_PRIVATE_KEY`, `SSH_KNOWN_HOSTS` | `PUBLIC_API_URL=https://api.zornavo.com`, `DEPLOY_PATH=/opt/zornavo` |
| `staging` | Deployment branches: `main` | xuddi shunday (staging server) | `PUBLIC_API_URL=https://api.staging.zornavo.com` |
| `mobile` | Required reviewers | `EXPO_TOKEN` | — |

`SSH_KNOWN_HOSTS`: `ssh-keyscan -p <port> -t ed25519 <IP>` (natijani serverdagi `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` bilan solishtiring).

**Repository variables:** `STAGING_ENABLED` (`true`/`false`), `NEXT_PUBLIC_API_URL` (build vaqtida Next.js'ga).

**Boshqa sozlamalar:**
- Branch protection (`main`): PR majburiy, 1 review, status checks: `Build, typecheck, lint, test`, `Infra tekshiruvlari`,
  `Gitleaks (sirlar)`, `Trivy (fayl tizimi)`, `CodeQL`; force-push va o'chirish taqiqlangan; imzolangan commitlar (tavsiya).
- Actions → General: "Workflow permissions" = **Read repository contents**; fork PR'lariga secrets berilmaydi;
  "Allow GitHub Actions to create and approve pull requests" — o'chiq.
- Security: Dependabot alerts + security updates, Secret scanning + **Push protection**, Code scanning (CodeQL) — yoqing.
- GHCR paketlari: **private**.

Workflow'lar: `ci.yml` (PR/push), `deploy.yml` + `_deploy.yml`, `security.yml` (gitleaks + Trivy fs, har kuni),
`codeql.yml`, `mobile.yml` (EAS, qo'lda), `dependabot.yml`. Barcha action'lar commit SHA bilan pinlangan.

---

## 7. Backup va tiklash (runbook)

> To'liq runbook'lar: [`docs/runbooks/`](../docs/runbooks/README.md) — backup/restore (RPO/RTO, drill natijalari),
> deploy/rollback, incident response, secret rotation, scaling, on-call, birinchi deploy. Drill: `infra/backup/drill.sh`.

### Nima, qayerga, qachon

| Ma'lumot | Usul | Asosiy | Ikkinchi | Jadval (Asia/Tashkent) |
| --- | --- | --- | --- | --- |
| PostgreSQL WAL | WAL-G `archive_command` (`archive_timeout=60s`) | R2 `zornavo-backups/walg/<env>` | rclone copy → S3/B2 `walg/<env>` | uzluksiz / har soat :17 |
| PostgreSQL to'liq nusxa | `backup-now.sh` (WAL-G base backup, zstd, libsodium) | R2 | ↑ (har soatlik nusxa bilan) | har kecha 02:30 |
| PostgreSQL mantiqiy dump | `logical-dump.sh` (`pg_dump -Fc \| age`, faqat public kalit serverda) | R2 `zornavo-backups/logical/<env>` | — | yakshanba 03:30 (8 hafta) |
| Asl audio/video | `sync-secondary.sh media` | R2 `zornavo-originals` | S3/B2 `media-crypt/originals` (rclone crypt) | har kecha 04:00 |
| Shartnoma PDF'lari | ↑ | R2 `zornavo-backups/contracts` | S3/B2 `media-crypt/contracts` | har kecha 04:00 |
| Tiklash sinovi | `verify-restore.sh` (toq oy — R2, juft oy — S3/B2) | — | — | har oyning 3-kuni 05:00 |
| HLS, Redis, Meilisearch | backup qilinmaydi (qayta yaratiladi) | — | — | — |

**Saqlash:** 14 kunlik + 8 haftalik + 12 oylik base backup (`retention.sh`: haftalik/oylik nusxalar WAL-G'da
`permanent` belgilanadi). **PITR oynasi — 14 kun** (shu davr ichida istalgan soniyaga). Haftalik/oylik nusxalar faqat
o'z vaqtiga tiklanadi. Ikkinchi provayderda o'chirish huquqi yo'q: muddat bucket lifecycle (masalan 400 kun) va
object lock bilan boshqariladi.

**RPO/RTO (taxminiy):** RPO ≤ 1 daqiqa (R2), ≤ 1 soat (ikkinchi provayder). RTO — baza hajmiga bog'liq
(50 GB ≈ 30–60 daqiqa), har oylik sinov natijasida haqiqiy vaqt Telegram'ga keladi.

### Qo'lda backup

```bash
dc exec backup backup-now.sh                 # to'liq nusxa + retention
dc exec backup backup-now.sh --permanent     # katta o'zgarishdan oldin (o'chirilmaydi)
dc exec backup wal-g backup-list --pretty --detail
dc exec backup retention.sh --dry-run
dc exec backup sync-secondary.sh all
```

### Point-in-time restore (masalan, noto'g'ri `DELETE` dan keyin)

1. **Vaqtni aniqlang** (Asia/Tashkent): masalan, xato 10:17:30 da bo'lgan → maqsad `2026-12-22 10:17:00+05`.
2. **Yozishni to'xtating:** `dc stop api worker` (web/studio/admin xizmat ko'rsatish sahifasini ko'rsatadi).
3. **Yangi volume'ga tiklang** (ishlayotgan baza tegilmaydi):
   ```bash
   NEW=zornavo_pg_data_restore_$(date +%Y%m%d%H%M)
   docker volume create "$NEW"
   # volume ichida postgres foydalanuvchisiga tegishli katalog
   dc run --rm --no-deps --user root --cap-add CHOWN -v "$NEW:/restore" --entrypoint sh backup \
     -c 'install -d -o postgres -g postgres -m 0700 /restore/pgdata'
   # base backup + WAL replay sozlamalari
   dc run --rm --no-deps -v "$NEW:/restore" --entrypoint restore.sh backup \
     --dest /restore/pgdata --target-time "2026-12-22 10:17:00+05"
   #   --source secondary   (R2 ishlamasa — ikkinchi provayderdan)
   #   --backup base_0000000100000A2B00000012   (aniq nusxa; standart LATEST)
   ```
4. **Postgres'ni yangi volume'ga o'tkazing:** `infra/prod/secrets.sh edit production` → `PG_DATA_VOLUME=<NEW>`
   (yoki vaqtincha `/run/zornavo/production/production.env` da), so'ng:
   ```bash
   dc up -d postgres && dc logs -f postgres    # "recovery stopping before commit ..." va "database system is ready"
   ```
5. **Tekshiring:** `dc exec postgres psql -U postgres -d zornavo -c "select count(*) from users"` va h.k.
6. **Tiklash sozlamalarini tozalang:**
   ```bash
   dc exec postgres psql -U postgres -c "ALTER SYSTEM RESET recovery_target_time" \
     -c "ALTER SYSTEM RESET recovery_target_action" -c "ALTER SYSTEM RESET recovery_target_timeline" \
     -c "ALTER SYSTEM RESET restore_command" -c "SELECT pg_reload_conf()"
   ```
7. **Ishga tushiring:** `dc up -d` → darhol yangi to'liq nusxa: `dc exec backup backup-now.sh`.
8. Eski volume'ni kamida 7 kun saqlang, keyin `docker volume rm zornavo_pg_data`.

**Butun server yo'qolganda:** yangi server → bootstrap → sirlar (offline age kaliti bilan qayta shifrlash, yangi server
kaliti qo'shib) → TLS → `deploy.sh production render` → yuqoridagi 3–7-qadamlar (`--target-time` siz = eng oxirgi holat).
Media R2'da qoladi; R2 ham yo'qolsa, `rclone copy secondarycrypt:originals r2media:zornavo-originals` (o'qish kaliti bilan)
va worker HLS'ni qayta yaratadi.

### Avtomatik tiklash sinovi

`verify-restore.sh` backup konteyneri ichida (Docker socket'siz): oxirgi nusxani `/scratch` ga tiklaydi, tarmoqsiz
vaqtinchalik PostgreSQL ishga tushiradi, `backup/sql/sanity.sql` (jadvallar, Prisma migratsiyalari, yaroqsiz indekslar,
checksum xatolari, asosiy jadvallar soni) ni bajaradi, natija va "ma'lumot eskiligi"ni Telegram'ga va Prometheus'ga
yozadi, keyin hammasini o'chiradi. Qo'lda: `dc exec backup verify-restore.sh secondary`.

---

## 8. Monitoring va ogohlantirishlar

- **Grafana** (`grafana.zornavo.com`, Access ortida): "Zornavo — umumiy holat" dashboard (so'rovlar, p95, 4xx/5xx,
  CPU/RAM/disk, konteynerlar, PostgreSQL, Redis, backup yoshi, xato loglari). Ma'lumot manbalari avtomatik
  (Prometheus, Loki, Alertmanager).
- **Prometheus** (30 kun / 20 GB): traefik, api (`/metrics`), worker, node, cadvisor, postgres, redis, loki, grafana, alloy.
- **Loki + Grafana Alloy:** barcha konteyner loglari 30 kun; Alloy tokenlar va telefon raqamlarini maskalaydi.
  (Promtail 2026-yilda EOL bo'lgani uchun uning vorisi Alloy ishlatiladi.)
- **Alertmanager → Telegram:** alohida "ops" bot va yopiq guruh. Qoidalar (`prod/monitoring/prometheus/rules/`):
  nishon ishlamayapti, API sog'lom replikasi yo'q, disk > 80% / > 90% / 24 soatda to'ladi, RAM/CPU, 5xx > 5%,
  p95 > 1.5 s, sertifikat muddati, Redis xotira/AOF, PostgreSQL down / WAL arxivlash xatosi / oxirgi arxiv > 15 daqiqa /
  replika kechikishi / ulanishlar / uzun tranzaksiya, base backup > 26 soat, WAL nusxasi > 3 soat, media nusxasi > 2 kun,
  tiklash sinovi > 35 kun, mantiqiy dump > 8 kun, backup vazifasi xatosi; Redis ishlamayapti; ilova (`rules/app.yml`):
  API route 5xx / p99 / event loop, to'lov webhook 5xx va imzo xatolari, navbat backlog/tiqilish, dead-letter, worker
  xatolari, SMS budjeti (Alloy `alert` log maydonidan `zornavo_log_alerts_total`), SMS provayder failover. Qoidalar
  unit testlari: `rules/tests/` (`promtool test rules`).
- **Uptime Kuma** (`status.zornavo.com`): tashqi tekshiruvlar (Cloudflare orqali, foydalanuvchi ko'rgandek).
- **Xatolarni kuzatish (Sentry SDK / GlitchTip):** `SENTRY_DSN_API`, `SENTRY_DSN_WORKER`, `SENTRY_DSN_WEB_SERVER`,
  brauzer — build arg `NEXT_PUBLIC_SENTRY_DSN`, mobil — `EXPO_PUBLIC_SENTRY_DSN`. Ixtiyoriy o'z serverimizdagi GlitchTip:
  `OBSERVABILITY_ENABLED=true` (`--profile observability`, `errors.<DOMAIN>`). PII tozalash va sozlash: `docs/OBSERVABILITY.md`.

Telegram chat ID: botni guruhga qo'shing, xabar yozing, `https://api.telegram.org/bot<TOKEN>/getUpdates` dan `chat.id`.

---

## 9. Kengaytirish (scaling)

**1-qadam — DB alohida serverga** (yuklama oshganda yoki xavfsizlik uchun):
1. Yangi server (masalan 8 vCPU / 32 GB / 500 GB NVMe) → bootstrap (`CF_ONLY=false`, 80/443 kerak emas).
2. afzal.cloud xususiy tarmog'i (yoki WireGuard) — serverlar orasidagi trafik internetdan o'tmasin.
3. DB serverda sirlar (`PGBOUNCER_HOST`, `DB_PRIVATE_IP`) va `ZORNAVO_ROLE=db`; `postgresql.conf` dagi xotira
   qiymatlarini yangi RAM'ga moslang. Ko'chirish: PITR orqali (7-bo'lim, 3-qadam) DB serverda tiklash →
   app'da yozishni to'xtatish → oxirgi WAL arxivlanishini kutish → DB serverda `--target-time` siz tiklash → ishga tushirish.
4. DB serverda ufw: `ufw allow from <APP_PRIVATE_IP> to any port 6432,9187,9100 proto tcp`.
5. App serverda `ZORNAVO_ROLE=app`, sirlarda `PGBOUNCER_HOST=<DB_PRIVATE_IP>`;
   `prod/monitoring/prometheus/targets/db.yml` (namuna: `remote.yml.example`).

**2-qadam — read replica:** `wal_level=replica` va `max_wal_senders` allaqachon yoqilgan. Replika serverida
`pg_basebackup -h <primary> -U zornavo_replica -R` (yoki WAL-G `backup-fetch` + `standby.signal` +
`primary_conninfo`). `pg_hba.conf` da `zornavo_replica` qatori bor; rolni yarating:
`CREATE ROLE zornavo_replica WITH REPLICATION LOGIN PASSWORD '...'` (parol sops'da) va DB serverda 5432-portni faqat replika IP'siga oching. Analitika/hisobotlar (`zornavo_readonly`)
replikaga yo'naltiriladi; Prometheus `PostgresReplicationLagHigh` ogohlantirishi tayyor.

**3-qadam — worker alohida:** `compose` faylidan faqat `worker` xizmati (`ZORNAVO_ROLE=app` + `docker compose up -d worker`),
`REDIS_URL`/`DATABASE_URL` xususiy IP'larga. FFmpeg uchun CPU ko'p server.

**4-qadam — bir nechta API:** bitta serverda `API_REPLICAS` (Traefik avtomatik load-balance qiladi, healthcheck bilan).
Bir nechta app serverda: Cloudflare Load Balancing (yoki DNS'da bir nechta origin) + har birida Traefik; sessiyalar
Redis/JWT'da bo'lgani uchun "sticky" kerak emas. Redis va Meilisearch'ni alohida serverga olib chiqish.

**Keyin:** `play_events` → ClickHouse; Kubernetes'ga o'tish (image'lar va healthcheck'lar tayyor).

---

## 10. Qonunchilik eslatmasi

Shaxsiy ma'lumotlar (foydalanuvchilar, telefonlar, to'lovlar) O'zbekistondagi serverdagi PostgreSQL'da. **DB backup'lari
ham shaxsiy ma'lumotdir:** standart sozlamada ular shifrlangan holda (libsodium, kalit faqat sizda) R2 va ikkinchi
provayderga (O'zbekistondan tashqarida) yuboriladi. Bu "Shaxsiy ma'lumotlar to'g'risida"gi qonunning lokalizatsiya
talabiga mosligini **yurist bilan tekshiring**. Agar mos bo'lmasa: `BACKUP_S3_ENDPOINT` bilan WAL-G'ni O'zbekistondagi
S3-mos omborga (afzal.cloud yoki boshqa mahalliy provayder) yo'naltiring, ikkinchi nusxa uchun ham mahalliy ikkinchi
joy tanlang. Media (R2) shaxsiy ma'lumot emas.

---

## 11. Siz tayyorlashingiz kerak bo'lgan hisoblar va kalitlar

| # | Nima | Qayerda ishlatiladi |
| --- | --- | --- |
| 1 | afzal.cloud server(lar), root kirish, xususiy tarmoq (keyin) | bootstrap |
| 2 | Cloudflare: zona `zornavo.com`, R2 yoqish, 4 bucket, 3 API token, Origin CA sertifikati, AOP yoqish, Zero Trust (Access) | 3-bo'lim |
| 3 | (TLS_MODE=letsencrypt bo'lsa) Cloudflare API token — Zone:DNS:Edit | `CF_DNS_API_TOKEN` |
| 4 | Ikkinchi provayder: Backblaze B2 yoki AWS S3 — bucket (object lock + versioning), write-only va read-only kalitlar | `SECONDARY_*` |
| 5 | Telegram: ops bot (@BotFather) + yopiq guruh | `TELEGRAM_ALERT_*` |
| 6 | GitHub: Environments, secrets, branch protection, GHCR private | 6-bo'lim |
| 7 | SSH kalitlari: o'zingizniki + GitHub deploy kaliti | bootstrap, `SSH_PRIVATE_KEY` |
| 8 | age kalitlari: server (bootstrap yaratadi) + egasining offline kaliti | `.sops.yaml` |
| 9 | SMS: Eskiz, Playmobile, sms.onlinegroup.uz kirish ma'lumotlari | `ESKIZ_*`, `PLAYMOBILE_*`, `ONLINEGROUP_*` |
| 10 | Google OAuth client ID, Telegram login bot | `GOOGLE_CLIENT_IDS`, `TELEGRAM_BOT_TOKEN` |
| 11 | Sentry loyihalari (ixtiyoriy) | `SENTRY_DSN_*` |
| 12 | Expo hisobi va token (mobil build) | `EXPO_TOKEN` |

### Ikkinchi provayder sozlamasi

**Backblaze B2:** bucket yaratishda **Object Lock** yoqing (keyin yoqib bo'lmaydi), standart retention — Governance 30 kun;
Lifecycle — "Keep only the last version" emas, balki fayllarni 400 kundan keyin o'chirish. Application keys:
- write-only (`SECONDARY_WO_*`): faqat shu bucket, `listBuckets, listFiles, writeFiles` (readFiles/deleteFiles **yo'q**);
- read-only (`SECONDARY_RO_*`): `listBuckets, listFiles, readFiles`.
Endpoint: `https://s3.<region>.backblazeb2.com`, `SECONDARY_S3_PROVIDER=Other`.

**AWS S3:** Versioning + Object Lock (Compliance yoki Governance, 30 kun), lifecycle: joriy versiyalar 400 kun,
eski versiyalar 30 kun. IAM: write-only — `s3:PutObject`, `s3:ListBucket`; read-only — `s3:GetObject`, `s3:ListBucket`.
`SECONDARY_S3_PROVIDER=AWS`, `SECONDARY_S3_ENDPOINT` bo'sh. Object Lock bucket'lari Content-MD5/checksum talab qiladi —
birinchi `sync-secondary.sh wal` natijasini tekshiring.

---

## 12. Fayllar xaritasi

```
infra/
├── README.md, SECURITY.md, .sops.yaml
├── backup/   Dockerfile, crontab, drill.sh, scripts/{common,backup-now,retention,sync-secondary,restore,verify-restore,
│             wal-push,wal-fetch,logical-dump,logical-restore}.sh, sql/{sanity,fingerprint,drill-data}.sql
├── prod/     docker-compose.yml, compose.db.yml, compose.monitoring.yml, compose.db-host.yml, .env.prod.example,
│             deploy.sh, secrets.sh, secrets/, traefik/, postgres/, pgbouncer/, redis/, monitoring/,
│             compose.edge.yml + edge/ (umumiy serverdagi Caddy ortida), presets/compose.small.yml (~8 GB server)
└── server/   bootstrap.sh, cloudflare-ips.sh, fetch-origin-pull-ca.sh, files/ (systemd, auditd)
```
