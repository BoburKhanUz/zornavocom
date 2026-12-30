# Zornavo'ni boshqa loyiha ishlayotgan serverga joylash (edge Caddy + GitHub Actions)

Bu yo'riqnoma **aynan shu server** uchun: Ubuntu 24.04, 4 vCPU, 7.8 GB RAM (boshqa loyiha ~1 GB ishlatadi), 4 GB swap,
Docker 29 + Compose v5, server O'zbekistonda. 80/443 (TCP va UDP 443) portlarni boshqa loyihaning Docker'dagi Caddy'si
— `edge-caddy-1` (`/opt/edge/compose.yml`) egallagan. Uning `Caddyfile`i faqat `import /etc/caddy/sites/*.caddy` qiladi:
har bir sayt — `/opt/edge/sites/` dagi bitta fayl. Alohida, bo'sh server bo'lsa — `infra/README.md` dagi to'liq yo'l
(`infra/server/bootstrap.sh`).

## Qanday ishlaydi

```
brauzer ──HTTPS──> Cloudflare (proxied) ──HTTPS──> edge-caddy-1 :443  (TLS: Let's Encrypt, Caddy o'zi oladi)
                                                       │  /opt/edge/sites/zornavo.caddy
                                                       │  HTTP, Docker tarmog'i `edge_default`
                                                       ▼
                                         zornavo-traefik:80 (Zornavo Traefik, host port YO'Q)
                                                       │  zornavo_edge (ichki tarmoq)
                                     api / web / studio / admin  (+ postgres, redis, meilisearch, worker ...)
```

- Zornavo alohida `zornavo` compose loyihasi: o'z tarmoqlari, bazasi, Redis'i, volume'lari. Boshqa loyihaning
  konteynerlari, bazasi va fayllariga tegmaydi.
- `ZORNAVO_EDGE=caddy` (edge rejimi): Traefik hostda hech qanday port ochmaydi, mavjud `edge_default` tarmog'iga
  `zornavo-traefik` nomi bilan qo'shiladi (`infra/prod/compose.edge.yml`). Traefik konfiguratsiyasi —
  `traefik/traefik.edge.yml`: oddiy HTTP, TLS/HTTPS yo'naltirish/Authenticated Origin Pulls yo'q (TLS Caddy'da).
  Xavfsizlik sarlavhalari (HSTS va h.k.), siqish, rate limit, admin allowlist avvalgidek Traefik'da.
- Boshqa loyiha stack'ida o'zgaradigan **yagona** narsa — `/opt/edge/sites/zornavo.caddy` fayli (biz yaratamiz, siz
  ko'chirasiz).
- `ZORNAVO_PRESET=small`: 8 GB umumiy server uchun xotira/CPU chegaralari (`infra/prod/presets/compose.small.yml`),
  monitoring stack o'chiq. **4 vCPU'da preset shart**: standart compose'da worker/postgres `cpus: 6.0` — Docker bunday
  konteynerni 4 yadroli hostda umuman yaratmaydi.
- small preset'da antivirus standart **talab bo'yicha** (`CLAMAV_MODE=ondemand`, `docs/CLAMAV.md`): clamd worker
  ichida faqat fayl kelganda yoqiladi va 5 daqiqa bo'sh tursa o'chadi (doimiy ~1 GB RAM tejaladi). Worker limiti
  avtomatik 2560M. Doimiy rejimga qaytarish: `CLAMAV_MODE=daemon`.

### Klient IP'si (rate limit, audit, admin allowlist uchun)

Caddy Zornavo'ga `X-Forwarded-For` va `X-Real-IP` ni **bitta** qiymat — haqiqiy klient IP'si bilan beradi; klient
yuborgan qiymatlar hech qachon o'tmaydi.

| `EDGE_CLOUDFLARE` | Klient IP qayerdan | Soxta sarlavhalar |
| --- | --- | --- |
| `true` (shu server, DNS Cloudflare orqali) | so'rov Cloudflare IP oralig'idan kelsa — `CF-Connecting-IP`; aks holda Caddy ko'rgan TCP manzil | Cloudflare bo'lmagan manbadan kelgan `CF-Connecting-IP`, `CF-IPCountry`, `CF-Ray`, `True-Client-IP` o'chiriladi |
| `false` (oddiy DNS) | Caddy ko'rgan TCP manzil | barcha `CF-*` sarlavhalar o'chiriladi |

Traefik `X-Forwarded-*` ga faqat `EDGE_PROXY_CIDRS` (Caddy tarmog'i, `172.18.0.0/16`) dan ishonadi; API esa faqat
Traefik manzilidan (`TRUSTED_PROXY_CIDRS` = `172.30.10.2/32,172.18.0.0/16`, compose.edge.yml avtomatik qo'yadi).
Cloudflare ro'yxati sayt fayliga `deploy.sh edge-site` paytida `cloudflare.com/ips` dan (`infra/server/cloudflare-ips.sh`)
yoziladi, yuklab bo'lmasa git'dagi ro'yxatdan (`traefik/dynamic/cloudflare.yml`).

`EDGE_CLOUDFLARE_STRICT=true` — Cloudflare'ni chetlab, server IP'siga to'g'ridan-to'g'ri kelgan so'rovlar 403 oladi
(Cloudflare WAF/DDoS himoyasini aylanib o'tib bo'lmaydi). Hammasi ishlagach yoqish tavsiya etiladi (6-qadam).

## ⚠️ Nima QILINMAYDI

- `infra/server/bootstrap.sh` **ishga tushirilmaydi** (SSH, firewall/DOCKER-USER, `/etc/docker/daemon.json` ni
  o'zgartiradi — boshqa loyihaga ta'sir qiladi). `infra/server/cloudflare-ips.sh apply` ham (u 80/443 ga firewall
  qo'yadi — boshqa loyiha saytlarini ham kesadi).
- `/opt/edge/compose.yml`, `/opt/edge/Caddyfile`, boshqa sayt fayllari (`lookly.caddy` va h.k.) **o'zgartirilmaydi**.
  `edge_default` tarmog'ini o'chirmang/qayta yaratmang — uni `/opt/edge` stack'i boshqaradi.
- `docker system prune`, `docker volume prune`, `docker network prune`, global `docker image prune -a` va
  `docker builder prune` ishlatilmaydi (boshqa loyihaning resurslari). Eski Zornavo image'larini deploy.sh o'zi
  tozalaydi — faqat `${IMAGE_REGISTRY}/zornavo-*` (pastda "Disk va CPU himoyasi").
- Sayt faylini Zornavo konteynerlari **healthy** bo'lmasdan oldin qo'shmang (aks holda Zornavo domenlari 502 beradi;
  boshqa loyihaga ta'sir qilmaydi, lekin keraksiz).

---

## 1. Serverni tayyorlash (bir marta, `sudo` bilan)

```bash
# deploy foydalanuvchisi (GitHub Actions shu nom bilan SSH qiladi); docker guruhi — docker CLI uchun
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy
sudo install -d -o deploy -g deploy -m 0755 /opt/zornavo
sudo install -d -o root -g deploy -m 0750 /etc/zornavo

# /run tmpfs (reboot'da tozalanadi): sirlar papkasi har yuklanishda qayta yaratiladi
echo 'd /run/zornavo 0700 deploy deploy -' | sudo tee /etc/tmpfiles.d/zornavo.conf
sudo systemd-tmpfiles --create /etc/tmpfiles.d/zornavo.conf

# sops + age (sirlarni shifrlash). sops — rasmiy GitHub release (checksum bilan tekshiring)
sudo apt-get update && sudo apt-get install -y age
SOPS_V=3.10.2
curl -fsSLO "https://github.com/getsops/sops/releases/download/v${SOPS_V}/sops-v${SOPS_V}.linux.amd64"
curl -fsSLO "https://github.com/getsops/sops/releases/download/v${SOPS_V}/sops-v${SOPS_V}.checksums.txt"
grep " sops-v${SOPS_V}.linux.amd64\$" "sops-v${SOPS_V}.checksums.txt" | sha256sum -c -
sudo install -m 0755 "sops-v${SOPS_V}.linux.amd64" /usr/local/bin/sops && rm -f sops-v${SOPS_V}.*
sops --version

# Server age kaliti — FAQAT shu serverda yaratiladi va hech qayerga ko'chirilmaydi
sudo -u deploy age-keygen -o /tmp/age.key
sudo install -o deploy -g deploy -m 0400 /tmp/age.key /etc/zornavo/age.key && sudo shred -u /tmp/age.key
sudo -u deploy age-keygen -y /etc/zornavo/age.key     # "age1..." — server PUBLIC kaliti (3-qadamda kerak)
```

GitHub Actions uchun alohida SSH kalit (**o'z kompyuteringizda**):

```bash
ssh-keygen -t ed25519 -f ~/.ssh/zornavo-deploy -N "" -C github-actions-deploy
cat ~/.ssh/zornavo-deploy.pub     # quyidagi authorized_keys ga
```

Serverda:

```bash
sudo install -d -o deploy -g deploy -m 0700 /home/deploy/.ssh
echo 'ssh-ed25519 AAAA...  github-actions-deploy' | sudo tee -a /home/deploy/.ssh/authorized_keys
sudo chown deploy:deploy /home/deploy/.ssh/authorized_keys && sudo chmod 0600 /home/deploy/.ssh/authorized_keys
```

Edge tarmog'ini tekshirish (nomi va subnet'i `.env`dagi `EDGE_NETWORK` / `EDGE_PROXY_CIDRS` ga mos bo'lishi kerak):

```bash
sudo docker inspect edge-caddy-1 --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{$v.IPAddress}}{{"\n"}}{{end}}'
#   edge-lookly 172.20.0.3
#   edge_default 172.18.0.2        <- Zornavo shu tarmoqqa qo'shiladi
sudo docker network inspect edge_default --format '{{range .IPAM.Config}}{{.Subnet}}{{end}}'   # 172.18.0.0/16
sudo docker network inspect edge_default --format '{{range .Containers}}{{.Name}} {{end}}'     # faqat edge-caddy-1
```

> **Nega `edge_default`?** U `/opt/edge` stack'ining standart tarmog'i, unda faqat `edge-caddy-1` bor — boshqa loyiha
> fayllarini o'zgartirmasdan ulanish mumkin. Muqobil: alohida `edge-zornavo` tarmog'i (`docker network create
> edge-zornavo` + `/opt/edge/compose.yml` da caddy'ga shu tarmoqni qo'shish) — Caddy bilan Zornavo orasida boshqa hech
> kim bo'lmaydi, lekin boshqa loyihaning compose faylini o'zgartirishni talab qiladi. Shunday qilsangiz:
> `EDGE_NETWORK=edge-zornavo`, `EDGE_PROXY_CIDRS=<uning subnet'i>`. Agar keyinchalik `/opt/edge` ga yangi servis
> qo'shilsa (u ham `edge_default` da bo'ladi va Traefik uning `X-Forwarded-*` sarlavhalariga ishonadi), shu variantga o'ting.

## 2. Cloudflare R2 (media va backup ombori)

Cloudflare → **R2** → Create bucket (Location: Automatic yoki Eastern Europe):

| Bucket | Vazifasi | Ommaviy? |
| --- | --- | --- |
| `zornavo-media` | HLS segmentlari, muqovalar (worker yozadi) | Ha — **Custom domain** `cdn.zornavo.com` (bucket → Settings → Custom Domains). `r2.dev` URL o'chiq |
| `zornavo-originals` | artist yuklagan asl audio/video (presigned PUT, katta fayl — multipart) | Yo'q |
| `zornavo-uploads` | muqova, avatar, banner, matn (presigned PUT) | Yo'q |
| `zornavo-private` | ariza hujjatlari, shartnomalar, ma'lumot eksporti (`S3_BUCKET_PRIVATE_LOCAL`) | Yo'q |
| `zornavo-backups` | WAL-G, mantiqiy dump (shifrlangan) | Yo'q |

**API tokenlar** (R2 → Manage R2 API Tokens → Create API token → *Object Read & Write*, **Apply to specific buckets
only**). Har birini alohida yarating — Access Key ID / Secret faqat bir marta ko'rsatiladi, darhol `production.env` ga:

| Token | Ruxsat | Bucket'lar | `.env` kalitlari |
| --- | --- | --- | --- |
| zornavo-app | Object Read & Write | media, originals, uploads, private, backups | `APP_R2_ACCESS_KEY_ID`, `APP_R2_SECRET_ACCESS_KEY` |
| zornavo-backup | Object Read & Write | **faqat** backups | `BACKUP_R2_ACCESS_KEY_ID`, `BACKUP_R2_SECRET_ACCESS_KEY` |
| zornavo-media-ro | Object Read only | originals, backups | `MEDIA_R2_RO_ACCESS_KEY_ID`, `MEDIA_R2_RO_SECRET_ACCESS_KEY` |

`R2_ACCOUNT_ID` — R2 bosh sahifasidagi Account ID.

Server ishlab turganda kalitlarni kiritish yoki almashtirish: `sudo -u deploy bash infra/prod/set-r2-keys.sh` — kalitlarni
ekranga chiqarmay so'raydi, R2'da sinaydi va yangi `production.env.sops` ni yozadi (keyin GitHub'ga yuklab, deploy).
`zornavo.com` zonasi va R2 **bitta Cloudflare akkauntida** bo'lishi shart, aks holda `cdn.` custom domain ulanmaydi.

**Ikkinchi backup provayderi (majburiy).** `backup` konteyneri har soat WAL-G arxivini va har kecha asl media/shartnoma
fayllarini Cloudflare'dan tashqaridagi S3-mos omborga nusxalaydi (`infra/backup/crontab`, ransomware/akkaunt yo'qolishiga
qarshi). `SECONDARY_*` qiymatlari compose'da majburiy (`:?`) — bo'sh qolsa deploy to'xtaydi, namuna (`change-me`) qolsa
har soat sinxronlash xatosi. Masalan Backblaze B2: bucket `zornavo-backup-secondary` (Object Lock tavsiya etiladi) va
ikkita Application Key — **faqat yozish** (`listBuckets, listFiles, writeFiles`; delete/read YO'Q) →
`SECONDARY_WO_*`, **faqat o'qish** (`listFiles, readFiles`) → `SECONDARY_RO_*`; `SECONDARY_S3_ENDPOINT` /
`SECONDARY_S3_REGION` — bucket sahifasidagi Endpoint (`.env.prod.example` → "ikkinchi provayder").

**Backup shifrlash kalitlari** (`production.env` da, OFFLINE nusxasi shart — ularsiz backup'ni tiklab bo'lmaydi):
`WALG_LIBSODIUM_KEY` (`openssl rand -hex 32`), `RCLONE_CRYPT_PASSWORD`, `RCLONE_CRYPT_SALT` (`openssl rand -hex 32`),
`BACKUP_AGE_RECIPIENTS` — haftalik mantiqiy dump uchun egasining age **public** kaliti (3-qadamdagi
`age-keygen -y ~/zornavo-owner.age` natijasi; yopiq kalit serverga qo'yilmaydi).

**CORS** — brauzer fayllarni to'g'ridan-to'g'ri R2'ga yuklaydi: web (`zornavo.com` — avatar), studio (`artist.`,
`leybl.`), admin (reklama kreativlari, hujjatlar). Kod faqat imzolangan **PUT** ishlatadi (`Content-Type` va
`Content-Length` imzoga kiradi; `Content-Length`ni brauzer o'zi qo'yadi). Katta audio multipart: har qism uchun PUT,
javobdagi **`ETag`** o'qiladi — `ExposeHeaders` da bo'lishi shart. POST (form upload) ishlatilmaydi. `label.` sahifa
bermaydi (`leybl.` ga yo'naltiriladi), lekin zarari yo'q. Quyidagini `zornavo-originals`, `zornavo-uploads` va
`zornavo-private` ga qo'ying (bucket → Settings → CORS Policy → Edit, JSON):

```json
[
  {
    "AllowedOrigins": [
      "https://zornavo.com",
      "https://artist.zornavo.com",
      "https://leybl.zornavo.com",
      "https://label.zornavo.com",
      "https://admin.zornavo.com"
    ],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

`zornavo-media` (CDN) uchun: `AllowedOrigins` yuqoridagidek + `"AllowedMethods": ["GET", "HEAD"]`,
`"AllowedHeaders": ["Range"]`, `"ExposeHeaders": ["Content-Length", "Content-Range", "ETag"]` (web pleyer HLS'ni
`fetch`/XHR bilan oladi).

> **Ma'lumotlarni lokalizatsiya qilish (ZRU-547).** Server va PostgreSQL O'zbekistonda — asosiy talab bajarilgan.
> Lekin **DB backup'lari (WAL-G, mantiqiy dump)** shifrlangan holda R2'ga (chet elda) ketadi, `zornavo-private`
> (shartnoma/ariza hujjatlari) ham hozir R2'da. Mamlakat ichida ham nusxa saqlash shartmi — **yurist bilan
> tasdiqlang**. Kerak bo'lsa: ikkinchi backup manzili O'zbekistondagi S3-mos omborga qaratiladi —
> `SECONDARY_S3_ENDPOINT=https://s3.<provayder>.uz`, `SECONDARY_S3_REGION`, `SECONDARY_S3_BUCKET`, `SECONDARY_WO_*`
> (faqat yozish) va `SECONDARY_RO_*` (faqat o'qish) kalitlari; yoki asosiy WAL-G omborini to'liq ko'chirish —
> `BACKUP_S3_ENDPOINT`/`BACKUP_S3_REGION`/`BACKUP_S3_PROVIDER=Other` (`.env.prod.example` → Backup).

## 3. Sirlar (`production.env` → sops)

O'z kompyuteringizda, repo ichida (sops va age o'rnatilgan bo'lsin):

1. Egasining offline age kaliti (server yo'qolsa tiklash uchun; yopiq qismi faqat sizda — parol menejeri/USB):
   `age-keygen -o ~/zornavo-owner.age` → `age-keygen -y ~/zornavo-owner.age` (public).
2. `infra/.sops.yaml` → `production` qoidasidagi ikkita namuna kalitni **server public kaliti** (1-qadam) va
   **egasining public kaliti** bilan almashtiring. (Namuna turganda `secrets.sh` ishlamaydi.)
3. `cp infra/prod/.env.prod.example /tmp/production.env` va to'ldiring. Parollar: `openssl rand -hex 32`
   (`change-me` qolmasin; API productionda namuna qiymat bilan ishga tushmaydi). Shu server uchun albatta:

```dotenv
DOMAIN=zornavo.com
IMAGE_REGISTRY=ghcr.io/<github-owner>        # kichik harflarda
WORKER_ENABLED=true
OBSERVABILITY_ENABLED=false

# Umumiy server: edge Caddy + kichik preset
ZORNAVO_EDGE=caddy
ZORNAVO_PRESET=small
EDGE_NETWORK=edge_default
EDGE_PROXY_CIDRS=172.18.0.0/16
EDGE_CLOUDFLARE=true                 # DNS Cloudflare orqali (proxied). Oddiy DNS bo'lsa: false
EDGE_CLOUDFLARE_STRICT=false         # hammasi ishlagach true (6-qadam)
CLAMAV_MODE=                         # bo'sh: small preset'da ondemand (antivirus faqat fayl kelganda). daemon QO'YMANG
WORKER_MEMORY_LIMIT_ONDEMAND=        # bo'sh: small preset'da 2560M (deploy.sh). 7G QO'YMANG
# MONITORING_ENABLED=                # bo'sh: small preset'da o'chiq (RAM). Yoqish: true (+~1.5-2.5 GB)
# admin.<domen> (va errors.*) uchun IP allowlist (vergul bilan, CIDR). Bo'sh = hammaga ochiq (faqat ilovadagi
# parol + TOTP himoyasi) — o'z IP'laringizni yoki Cloudflare Access (Zero Trust) qo'yish tavsiya etiladi:
ADMIN_ALLOWLIST=
# TELEGRAM_ALERT_BOT_TOKEN / _CHAT_ID — ixtiyoriy (deploy va backup xabarlari); monitoring o'chiq bo'lsa
# GRAFANA_ADMIN_PASSWORD ham bo'sh qolishi mumkin

# Edge rejimida ishlatilmaydi (TLS Caddy'da), bo'sh qoldiring:
TRAEFIK_BIND=
TLS_MODE=origin
CF_DNS_API_TOKEN=
```

   `.env.prod.example` dagi boshqa `change-me` qiymatlari ham to'ldiriladi: barcha `PG_*`/`REDIS_PASSWORD`/
   `MEILI_MASTER_KEY`/`JWT_*`/`OTP_SECRET`/`CDN_SIGNING_SECRET`/`METRICS_TOKEN` (≥ 32 belgi) — `openssl rand -hex 32`
   (faqat hex: parollar URL ichiga qo'yiladi), `FIELD_ENCRYPTION_KEYS=1:$(openssl rand -base64 32)`, R2 kalitlari
   (2-qadam), `SECONDARY_*` va backup kalitlari (2-qadam oxiri). `SMTP_*` — email kerak bo'lsa.

   Tarmoqlar: Zornavo `172.30.10.0/24` (`EDGE_SUBNET`) va `172.30.20.0/24` (`EGRESS_SUBNET`) ishlatadi; serverdagi
   `172.17-20.x` bilan to'qnashmaydi. Ichki tarmoqlar (`backend`, `db`, ...) Docker'ning bo'sh pool'idan oladi.
4. Shifrlash va commit:

```bash
infra/prod/secrets.sh encrypt production /tmp/production.env && shred -u /tmp/production.env
infra/prod/secrets.sh check production
git add infra/.sops.yaml infra/prod/secrets/production.env.sops && git commit -m "infra: production secrets (sops)"
```

   Keyin o'zgartirish: `infra/prod/secrets.sh edit production` → commit → deploy.
   SMS, to'lov, Google/Apple/Telegram kalitlari bu faylga emas — ishga tushgach admin → **Integratsiyalar** da.

## 4. GitHub sozlamalari

**Settings → Environments → New environment → `production`:**

| Tur | Nom | Qiymat |
| --- | --- | --- |
| Secret | `SSH_HOST` | server IP yoki hostname |
| Secret | `SSH_PORT` | `22` (yoki o'zingizniki) |
| Secret | `SSH_USER` | `deploy` |
| Secret | `SSH_PRIVATE_KEY` | `~/.ssh/zornavo-deploy` faylining **to'liq** mazmuni |
| Secret | `SSH_KNOWN_HOSTS` | `ssh-keyscan -p 22 -t ed25519 <server IP>` natijasi (barmoq izini serverda `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` bilan solishtiring) |
| Variable | `PUBLIC_API_URL` | `https://api.zornavo.com` |
| Variable | `DEPLOY_PATH` | `/opt/zornavo` |

Himoya: **Required reviewers** — o'zingiz. **Deployment branches and tags → Selected branches**: `main`.

- `main` ga push → avtomatik build → production (tasdiq bilan).
- Dev branch'dan (`claude/pensive-pasteur-nvbqjl`) to'g'ridan-to'g'ri chiqarish: Deployment branches ro'yxatiga shu
  branch nomini qo'shing, keyin **Actions → Deploy → Run workflow → Branch: o'sha branch, environment: production**.
  Ro'yxatda bo'lmagan branch'dan ishga tushirilsa, GitHub job'ni Environment qoidasi bilan rad etadi. Xavfsizroq
  yo'l — PR orqali `main` ga birlashtirish.

**Settings → Secrets and variables → Actions → Variables:** `STAGING_ENABLED=false`,
`NEXT_PUBLIC_API_URL=https://api.zornavo.com`. **Settings → Actions → General → Workflow permissions:** Read.

GHCR'ga kirish deploy paytida avtomatik (vaqtinchalik `GITHUB_TOKEN`, oxirida logout). Workflow butun `infra/`
papkasini (`dev/` dan tashqari) `rsync` bilan `/opt/zornavo/infra` ga yuboradi — `compose.edge.yml`, `presets/`,
`edge/`, `traefik/traefik.edge.yml` ham.

## 5. DNS (Cloudflare, `zornavo.com` zonasi)

`@`, `www`, `api`, `artist`, `leybl`, `label`, `admin` → `A` server IP, **Proxied** (to'q sariq bulut). **`AAAA`
qo'shmang**: Cloudflare mijozlarga IPv6'ni o'zi beradi, origin'ga esa IPv4 orqali ulanadi. Origin'da `AAAA` bo'lsa
Cloudflare IPv6 bilan ulanadi va Docker (IPv6'siz `edge_default`) bunday ulanishni userland-proxy orqali o'tkazadi —
Caddy manba sifatida `172.18.0.1` ni ko'radi: klient IP'si yo'qoladi (rate limit hammani bitta IP deb sanaydi),
`EDGE_CLOUDFLARE_STRICT=true` da esa IPv6 orqali kelgan hamma so'rov 403. `grafana`/`status` faqat `MONITORING_ENABLED=true` bo'lsa, `errors` — `OBSERVABILITY_ENABLED=true` bo'lsa.
`cdn` — R2 custom domain (2-qadam, Cloudflare o'zi qo'shadi).

- **SSL/TLS → Overview → Full (strict).** Edge Caddy har bir domen uchun haqiqiy Let's Encrypt sertifikatini oladi,
  shuning uchun strict ishlaydi; Cloudflare Origin CA sertifikati va Authenticated Origin Pulls **kerak emas**
  (edge rejimida ishlatilmaydi).
- Sertifikat HTTP-01 challenge bilan olinadi: Let's Encrypt `http://<domen>/.well-known/acme-challenge/...` ni
  Cloudflare orqali so'raydi. **Always Use HTTPS** yoqilgan qolishi mumkin (odatda challenge'ga xalaqit bermaydi;
  Caddy keyingi yangilashlarda HTTPS orqali ham javob beradi). Lekin WAF/Firewall qoidasi, "Under Attack" rejimi yoki Bot Fight `/.well-known/acme-challenge/`
  ni bloklamasin. Birinchi sertifikat olinmasa (Caddy logida `challenge failed`): vaqtincha yozuvlarni **DNS only**
  (kulrang) qiling, sertifikat olingach yana Proxied.
- **SSL/TLS → Edge Certificates:** Minimum TLS 1.2, HSTS'ni Cloudflare'da yoqish shart emas (Traefik yuboradi).

**Cloudflare'siz (oddiy DNS) variant:** yozuvlar to'g'ridan-to'g'ri server IP'siga, `.env` da `EDGE_CLOUDFLARE=false`
(va `EDGE_CLOUDFLARE_STRICT=false`). Caddy sertifikatni HTTP-01 yoki TLS-ALPN-01 bilan oladi; klient IP — TCP manzil.

## 5a. Cloudflare: oqim keshi

Erta tinglash (presale) va preview oqimlari hamda AES kalitlari CDN keshiga **tushmasligi** kerak
([PRESALE.md](PRESALE.md) §4): aks holda muddati o'tgan yoki boshqa foydalanuvchiga berilgan imzoli playlist keshdan
qaytadi. Qaysi so'rovlar:

| So'rov | Ko'rinishi | Kim beradi |
| --- | --- | --- |
| Presale treki (premyeradan oldin) va 30 s preview playlist'i | `https://cdn.zornavo.com/<hls-yo'li>/index.m3u8?exp=…&p=…&np=1&sig=…` (preview: `…/hls/p/<presaleId>/<ver>/…`) | API imzolaydi (`GET /tracks/:id/stream`, `POST /presales/:id/preview`); `np=1` imzoga kiradi |
| AES-128 kaliti | `https://api.zornavo.com/media/keys/<keyId>` (playlist'dagi `#EXT-X-KEY URI`) | API, `Cache-Control: no-store, private`, sarlavha `x-zn-key-token` |
| Kalit tokeni | `POST https://api.zornavo.com/media/key-token/<trackId>` | API |

Segmentlar (`.ts`/`.aac`, query'siz) AES-128 bilan shifrlangan, kalitsiz foydasiz — ular odatdagi HLS qoidasi bo'yicha
keshlanaveradi ([infra/README.md](../infra/README.md) §3, "cdn.zornavo.com — kesh qoidalari").

**1. Cache Rule — bypass** (Cloudflare → `zornavo.com` → **Caching → Cache Rules → Create rule**):

1. Rule name: `zornavo-stream-bypass`.
2. **Custom filter expression → Edit expression** va quyidagini qo'ying:

   ```
   (http.host eq "cdn.zornavo.com" and any(http.request.uri.args["np"][*] eq "1"))
   or (http.host eq "api.zornavo.com" and starts_with(http.request.uri.path, "/media/keys/"))
   or (http.host eq "api.zornavo.com" and starts_with(http.request.uri.path, "/media/key-token/"))
   ```

   (`http.request.uri.args` tahrirchida bo'lmasa, birinchi qatorni
   `(http.host eq "cdn.zornavo.com" and http.request.uri.query contains "&np=1&")` bilan almashtiring — API query'ni
   doim `exp, p, np, sig` tartibida yozadi.)
3. **Cache eligibility → Bypass cache.** Browser TTL — *Respect origin* (o'zgartirmang).
4. **Deploy.** So'ng qoidalar ro'yxatida bu qoidani **eng pastga** suring: Cache Rules ketma-ket qo'llanadi, bir nechtasi
   mos kelsa **keyingisi ustun** — HLS uchun "Eligible for cache / query string'ni e'tiborsiz qoldirish" qoidasi
   undan keyin tursa, `np=1` playlist yana keshlanadi.

**2. Transform Rule — `Cache-Control: no-store`** (R2 obyektlari o'zi sarlavha bermaydi; brauzer va oraliq proksilar
ham saqlamasligi uchun). **Rules → Transform Rules → Modify Response Header → Create rule**:

1. Rule name: `zornavo-presale-no-store`.
2. Expression: `(http.host eq "cdn.zornavo.com" and any(http.request.uri.args["np"][*] eq "1"))`.
3. **Set static**: header `Cache-Control`, value `no-store, private`. **Deploy.**

(API kalit javoblari bu sarlavhani o'zi qo'yadi — Transform kerak emas.)

**3. Tekshirish.** `cf-cache-status` presale/preview playlist va kalitlar uchun **`BYPASS`** (qoida ishladi) yoki
**`DYNAMIC`** (Cloudflare umuman keshlashga urinmadi) bo'lishi kerak; hech qachon `HIT`, `MISS`, `EXPIRED` emas.
Har birini **ikki marta** so'rang — ikkinchisida ham `HIT` chiqmasin.

```bash
API=https://api.zornavo.com
TOKEN=...            # presale xaridori (yoki artist jamoasi) akkauntining access token'i
TRACK=...            # premyerasi hali kelmagan presale treki ID'si
PRESALE=...          # live holatdagi presale ID'si

# a) Presale treki playlist'i (np=1)
URL=$(curl -s -H "Authorization: Bearer $TOKEN" "$API/tracks/$TRACK/stream" | jq -r .url)
echo "$URL" | grep -q 'np=1' && echo "np=1 bor"
for i in 1 2; do curl -s -o /dev/null -D - "$URL" | grep -iE '^(cf-cache-status|cache-control):'; done
# kutiladi (ikkala safar): cf-cache-status: BYPASS   cache-control: no-store, private

# b) 30 s preview playlist'i (mehmon ham oladi)
PURL=$(curl -s -X POST "$API/presales/$PRESALE/preview" | jq -r .url)
for i in 1 2; do curl -s -o /dev/null -D - "$PURL" | grep -iE '^(cf-cache-status|cache-control):'; done
# kutiladi: cf-cache-status: BYPASS   cache-control: no-store, private

# c) AES kaliti: playlist'dagi #EXT-X-KEY URI
KEY_URI=$(curl -s "$URL" | grep -o 'URI="[^"]*"' | head -1 | cut -d'"' -f2)
echo "$KEY_URI"      # https://api.zornavo.com/media/keys/<keyId>
for i in 1 2; do curl -s -o /dev/null -D - "$KEY_URI" | grep -iE '^(HTTP|cf-cache-status|cache-control)'; done
# kutiladi: HTTP/2 404 (tokensiz — kalit berilmaydi), cf-cache-status: BYPASS (yoki DYNAMIC), cache-control: no-store, private

# d) Nazorat: oddiy (presale bo'lmagan) trek segmenti keshlanishi kerak — qoida ortiqcha ushlamayapti
NURL=$(curl -s -H "Authorization: Bearer $TOKEN" "$API/tracks/<oddiy-trek-id>/stream" | jq -r .url)
SEG=$(curl -s "$NURL" | grep -v '^#' | head -1)
BASE=${NURL%/*}
for i in 1 2; do curl -s -o /dev/null -D - "$BASE/$SEG" | grep -i '^cf-cache-status:'; done
# kutiladi: birinchisi MISS (yoki HIT), ikkinchisi HIT
```

`HIT` chiqsa: qoida tartibini (bypass eng pastda), ifodadagi host nomini va Cloudflare → **Caching → Configuration →
Purge Cache → Custom purge** (`https://cdn.zornavo.com/hls/` prefiksi) bilan eski nusxalar tozalanganini tekshiring.
Bir xil natijani **Rules → Trace** (URL kiriting) ham ko'rsatadi: qaysi Cache Rule mos kelgani yoziladi.

## 6. Birinchi deploy

1. Kodni `main` ga birlashtiring (yoki 4-qadamdagi qo'lda yo'l) → Actions → **Deploy** → build (7 ta image, Trivy) →
   production'da **Approve**. Server tomonda `deploy.sh production deploy <sha>`: sirlarni ochish → `edge_default`
   tarmog'ini tekshirish → pull → migratsiya → `up` → health → xato bo'lsa avtomatik rollback.
   Birinchi ishga tushishda PostgreSQL bazani yaratadi (initdb + rollar, ~1 daqiqa) — migratsiya u tayyor bo'lgach
   boshlanadi. ClamAV (ondemand) deployni kutdirmaydi: imzo bazasini (~110 MB) worker birinchi fayl skanidan oldin
   yuklaydi — birinchi yuklangan trek bir necha daqiqa "tekshirilmoqda" holatida turishi normal.
   Bu bosqichda **"Tashqi health check" qadami xato beradi** — Caddy hali Zornavo domenlarini bilmaydi (keyingi qadam).
   Shu sababli workflow rollback qilmoqchi bo'ladi; birinchi deployda qaytariladigan versiya yo'q — konteynerlar
   ishlab qoladi. Tekshirish:

```bash
sudo -u deploy /opt/zornavo/infra/prod/deploy.sh production status     # hammasi running / healthy
sudo docker run --rm --network edge_default curlimages/curl -s -o /dev/null -w '%{http_code}\n' \
  -H 'Host: api.zornavo.com' http://zornavo-traefik/health        # 200
```

2. Caddy sayt faylini yaratish va ulash (**faqat** yuqoridagi tekshiruvlar o'tgach):

```bash
sudo -u deploy /opt/zornavo/infra/prod/deploy.sh production edge-site     # -> /run/zornavo/production/zornavo.caddy
sudo cat /run/zornavo/production/zornavo.caddy                            # ko'rib chiqing
sudo install -m 0644 -o root -g root /run/zornavo/production/zornavo.caddy /opt/edge/sites/zornavo.caddy
sudo docker exec edge-caddy-1 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile   # "Valid configuration"
sudo /opt/edge/reload.sh
sudo docker logs --since 5m edge-caddy-1 2>&1 | grep -E 'zornavo|error' | tail -20   # "certificate obtained successfully"
```

   `validate` xato bersa — `reload.sh` ni ishga tushirmang, faylni o'chiring (`sudo rm /opt/edge/sites/zornavo.caddy`)
   va xatoni yuboring. Boshqa loyiha saytlari tekshiruvi: `curl -sI https://lookly.uz | head -1`.

3. Tashqi tekshiruv (o'z kompyuteringizdan):

```bash
curl -sS https://api.zornavo.com/health                       # {"status":"ok",...}
curl -sSI https://zornavo.com | head -5                       # 200, strict-transport-security
curl -sSI https://www.zornavo.com/foo | grep -i location      # https://zornavo.com/foo
curl -sSI http://zornavo.com | head -3                        # 301/308 -> https
curl -sSI https://label.zornavo.com | grep -i location        # https://leybl.zornavo.com/
curl -sSI https://admin.zornavo.com | head -1
# Klient IP to'g'ri aniqlanayotganini Traefik access logida ko'rish (serverda; o'z IP'ingiz chiqishi kerak,
# Cloudflare yoki 172.x emas):
sudo docker logs --since 2m zornavo-traefik-1 2>&1 | grep -o '"ClientHost":"[^"]*"' | sort | uniq -c | tail
```

4. GitHub'da **Deploy** ni qayta ishga tushiring (yoki keyingi push) — endi tashqi health check ham o'tadi.
5. Hammasi ishlasa: `infra/prod/secrets.sh edit production` → `EDGE_CLOUDFLARE_STRICT=true` → commit → deploy →
   `deploy.sh production edge-site` → 2-banddagi `install` + `validate` + `reload.sh` (sayt fayli o'zgargan bo'lsa,
   `diff /opt/edge/sites/zornavo.caddy /run/zornavo/production/zornavo.caddy`). Tekshirish:
   `curl -sk --resolve api.zornavo.com:443:<server IP> https://api.zornavo.com/health -o /dev/null -w '%{http_code}\n'` → `403`.

**Birinchi super admin:** `docs/runbooks/first-deploy.md` → 7-bo'lim. U yerdagi `dc` — quyidagi yordamchi (deploy.sh
bilan aynan bir xil compose fayllari/profillari: edge, small preset, ClamAV ondemand; fayllar ro'yxatini qo'lda
yozmang — `compose.clamav-ondemand.yml` unutilsa `up` doimiy clamav'ni qayta yoqadi):

```bash
sudo -iu deploy
dc() { /opt/zornavo/infra/prod/deploy.sh production compose "$@"; }
dc ps
```

**Birinchi deploydan keyin (bir marta):**

- PostgreSQL image tegini qotiring — aks holda image yangilanganda (taxminan haftada bir) `postgres` qayta yaratiladi (qisqa uzilish):
  `cat /opt/zornavo/state/production/image-tag.env` → `infra/prod/secrets.sh edit production` → `PG_IMAGE_TAG=<o'sha sha>`
  → commit → deploy. Keyin faqat `infra/backup` o'zgarganda yangilanadi (`docs/runbooks/deploy-rollback.md`).
- Backup va tiklashni tekshiring (R2 kalitlari noto'g'ri bo'lsa WAL arxivlanmaydi va `pg_wal` diskni to'ldiradi):
  `dc exec backup backup-now.sh` → `dc exec backup verify-restore.sh primary` → `dc exec backup logical-dump.sh` →
  `dc exec backup sync-secondary.sh wal` (`docs/runbooks/first-deploy.md` → 6-bo'lim); `dc logs --tail 50 postgres | grep -i archive`
  da xato bo'lmasin. Monitoring o'chiq bo'lgani uchun backup xatolari faqat Telegram'ga (`TELEGRAM_ALERT_*`) va
  `dc logs backup` ga yoziladi — Telegram'ni sozlash tavsiya etiladi.

## 7. Kundalik ishlar

```bash
D=/opt/zornavo/infra/prod/deploy.sh
sudo -u deploy $D production status            # holat + joriy/oldingi versiya, edge va preset rejimi
sudo -u deploy $D production rollback          # oldingi muvaffaqiyatli versiyaga (migratsiyalar qaytmaydi)
sudo -u deploy $D production up                # joriy versiyani qayta ko'tarish (sirlarni qayta ochadi)
sudo -u deploy $D production edge-site -       # Caddy sayt faylini ekranga chiqarish
sudo -u deploy $D production compose logs --tail 100 api   # istalgan docker compose buyrug'i (to'g'ri fayllar bilan)
```

**Reboot'dan keyin**: `/run/zornavo` (sirlar) tozalanadi. Sirlar Docker'dan **oldin** qayta chiqishi kerak — aks holda
postgres ko'tarilmaydi, Docker esa yo'q fayllar o'rniga `root` egaligida bo'sh papkalar yaratadi. Bir marta yoqing:

```bash
sudo install -m 0644 /opt/zornavo/infra/server/files/zornavo-secrets@.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now zornavo-secrets@production.service
systemctl status zornavo-secrets@production.service --no-pager   # active (exited)
```

Baribir ko'tarilmasa (qo'lda tiklash):

```bash
sudo find /run/zornavo -mindepth 1 -depth -type d -empty -delete   # faqat bo'sh papkalar
cd / && sudo -H -u deploy /opt/zornavo/infra/prod/deploy.sh production up
```

Cloudflare IP ro'yxati o'zgarsa (yiliga 1-2 marta): `deploy.sh production edge-site` → `diff` → `install` + `reload.sh`.

## 8. RAM byudjeti (small preset)

Chegara (limit) — konteyner undan oshsa OOM; odatiy RSS — bo'sh/o'rtacha yuklamada kutiladigan iste'mol (taxmin).

| Servis | Limit | Odatiy RSS | Izoh |
| --- | ---: | ---: | --- |
| postgres | 1.5 GB | 0.4-0.8 GB | shared_buffers 384MB, max_connections 100, work_mem 8MB |
| pgbouncer | 256 MB | ~10 MB | o'zgarmagan |
| backup (WAL-G cron) | 1 GB | ~30 MB (backup paytida 200-400 MB) | WALG_UPLOAD_CONCURRENCY 2 |
| postgres-exporter | 128 MB | ~20 MB | |
| redis | 256 MB | 20-60 MB | maxmemory 160MB, `noeviction` (BullMQ) |
| meilisearch | 512 MB | 100-250 MB | MEILI_MAX_INDEXING_MEMORY 256Mb, 1 thread |
| api ×1 | 768 MB | 250-350 MB | Node heap 512MB |
| worker (+ clamd ondemand) | 2.5 GB | ~200 MB bo'sh; skan paytida +1.0-1.3 GB (clamd, 5 daqiqa bo'sh tursa to'xtaydi); FFmpeg paytida +0.4-0.8 GB | media concurrency 1, boshqa navbatlar 2; `CLAMAV_MODE=ondemand` |
| clamav | — | — | ondemand'da alohida konteyner yo'q (`CLAMAV_MODE=daemon` bo'lsa: 1.5 GB limit, doimiy 1.0-1.3 GB) |
| web | 512 MB | 150-250 MB | Next.js kesh tmpfs 128MB |
| studio | 512 MB | 120-200 MB | |
| admin | 384 MB | 100-150 MB | |
| traefik | 256 MB | 50-80 MB | |
| socket-proxy | 64 MB | ~10 MB | |
| **Jami Zornavo** | (8.6 GB limitlar yig'indisi) | **~2.0-2.5 GB** odatiy, **~4.5 GB** cho'qqi (skan + transkod) | |

Server: 7.8 GB − boshqa loyiha ~1 GB − OS/Docker/sahifa keshi ~0.7 GB ≈ **6 GB** Zornavo uchun + 4 GB swap. Odatiy
yuklamada ~3.5 GB zaxira qoladi. Limitlar yig'indisi RAM'dan katta — bu normal (hamma bir vaqtda cho'qqiga chiqmaydi);
xavf belgilari: `free -h` da `available` < 500 MB, swap faol ishlatilsa, `dmesg | grep -i oom`.

Qo'shimcha tejash dastaklari: monitoring o'chiq (standart); `API_REPLICAS` — preset 1 ta qiladi (2 ta: +~300 MB);
ClamAV ondemand rejimida faqat skan paytida xotira oladi; uni butunlay o'chirish yuklangan fayllarni virus
tekshiruvisiz qoldiradi (tavsiya etilmaydi).

Kuzatish:

```bash
sudo docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}\t{{.MemPerc}}\t{{.CPUPerc}}'
free -h && swapon --show
sudo docker ps --filter name=zornavo --format '{{.Names}} {{.Status}}' | grep -v healthy   # muammoli konteynerlar
sudo dmesg -T | grep -i -E 'oom|killed process' | tail
```

### Disk va CPU himoyasi

- **Docker loglari**: har konteyner `json-file`, `LOG_MAX_SIZE` × `LOG_MAX_FILE` (standart 50m × 3 ≈ 150 MB) bilan
  aylantiriladi (`x-logging` anchor'lari: docker-compose.yml, compose.db.yml, compose.monitoring.yml). Alloy loglarni
  Docker API orqali o'qiydi — drayver o'zgartirilmagan. Yangi qiymat konteyner qayta yaratilganda kuchga kiradi.
- **Eski image'lar**: muvaffaqiyatli deploydan keyin `prune_old_images` — `history.log`dagi oxirgi `IMAGE_KEEP`
  (standart 3: joriy + 2 oldingi) teg, `previous-tag` va `PG_IMAGE_TAG` saqlanadi, qolgan
  `${IMAGE_REGISTRY}/zornavo-*` teglari va shu repolarga tegishli tegsiz image'lar o'chiriladi (`-f` siz: ishlatilayotgani
  tegilmaydi). `IMAGE_KEEP=0` — o'chiq. Boshqa loyihaning image'lari va build keshi ko'rilmaydi.
- **FFmpeg ustuvorligi**: worker ffmpeg/ffprobe'ni `ionice -c3 -t nice -n 10` ostida ishga tushiradi (`FFMPEG_NICE`,
  0 — o'chiq; `FFMPEG_IONICE_IDLE`). Transkodlash API va boshqa loyihaning CPU/diskini siqib chiqarmaydi, faqat bo'sh
  resursdan foydalanadi. `ionice` faqat BFQ disk rejalashtiruvchisida to'liq ta'sir qiladi
  (`cat /sys/block/*/queue/scheduler`); `nice` har doim ishlaydi. Worker logida: `ffmpeg ustuvorligi`.

```bash
sudo docker system df                                  # image/konteyner/log hajmi
sudo du -sh /var/lib/docker/containers/*/*-json.log | sort -h | tail
```

## 9. Muammolar

| Belgi | Sabab / yechim |
| --- | --- |
| deploy: `'edge_default' Docker tarmog'i yo'q` | edge Caddy ishlamayapti yoki tarmoq nomi boshqa — 1-qadamdagi `docker inspect`, `EDGE_NETWORK` |
| deploy: `range of CPUs is from 0.01 to 4.00` | `ZORNAVO_PRESET=small` berilmagan |
| Zornavo domenlari 502 | Traefik ishlamayapti: `deploy.sh production status`, `docker logs zornavo-traefik-1` |
| Cloudflare 526 | Caddy'da hali sertifikat yo'q — Caddy logi; 5-qadamdagi ACME eslatmasi |
| Hamma so'rovlar bitta IP'dan (172.18.x) ko'rinadi | `EDGE_PROXY_CIDRS` Caddy subnet'iga mos emas; `.env` → `up` |
| `EDGE_CLOUDFLARE_STRICT=true` dan keyin hamma 403 | DNS Proxied emas (kulrang) — Cloudflare'da yoqing yoki strict'ni o'chiring |
| Yuklash (upload) CORS xatosi | 2-qadamdagi R2 CORS JSON, `ExposeHeaders: ETag` |

**Eski usul** (host'dagi nginx `stream` SNI passthrough, Traefik `TRAEFIK_BIND=127.0.0.1` / `TRAEFIK_HTTP_PORT` /
`TRAEFIK_HTTPS_PORT` loopback portlarda, PROXY protocol) kodda saqlangan, lekin bu serverda ishlatilmaydi — bu yerda
80/443 Docker'dagi Caddy'da va TLS'ni u tugatadi.
