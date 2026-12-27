# Zornavo — xavfsizlik siyosati va tekshiruv ro'yxati

Bu hujjat infratuzilma xavfsizligi, hisoblar himoyasi, kalitlar egaligi va hodisalarga javob tartibini belgilaydi.
Texnik sozlash: [README.md](README.md).

## 1. Himoya qatlamlari (qisqacha)

| Qatlam | Nima qilingan |
| --- | --- |
| Chekka (Cloudflare) | DDoS, WAF managed rules, rate limiting (`/auth/*`), bot himoyasi, admin/monitoring uchun **Cloudflare Access** (MFA) |
| Origin | 80/443 faqat Cloudflare IP'laridan (ipset + `DOCKER-USER`, haftalik yangilanadi), Traefik'da ham Cloudflare bo'lmagan manba rad etiladi, **Authenticated Origin Pulls** (mTLS, zonaga xos CA tavsiya etiladi — 5.1), TLS 1.2+ va faqat AEAD shifrlar, HSTS va xavfsizlik sarlavhalari |
| Server | SSH faqat kalit bilan, root kirish yo'q, `AllowUsers deploy`, ixtiyoriy nostandart port va IP cheklovi, fail2ban, ufw, auditd, avtomatik xavfsizlik yangilanishlari, kernel/sysctl hardening |
| Konteynerlar | non-root (CI tekshiradi), `read_only` root FS, `no-new-privileges`, `cap_drop: ALL`, resurs limitlari, ichki tarmoqlar (DB/Redis/Meili hostga ochilmagan va internetga chiqmaydi), Docker socket faqat o'qish proxy orqali |
| Ma'lumotlar | PostgreSQL `scram-sha-256`, superuser tarmoqdan kira olmaydi, alohida least-privilege rollar, Redis paroli va xavfli buyruqlar o'chirilgan, sirlar fayl (Docker secrets) sifatida |
| Sirlar | git'da faqat sops+age bilan shifrlangan; serverda faqat RAM'da (`/run/zornavo`, tmpfs) |
| Ta'minot zanjiri | gitleaks, Trivy (fs + har bir image, CRITICAL = to'xtash), CodeQL, Dependabot, action'lar SHA bilan pinlangan, image'lar SBOM + provenance bilan |
| Backup | shifrlangan (libsodium / rclone crypt), ikki provayder, write-only kalitlar, bucket lock / object lock, oylik avtomatik tiklash sinovi |

## 2. PostgreSQL rollari

| Rol | Huquq | Kim |
| --- | --- | --- |
| `postgres` | superuser — faqat konteyner ichidan (unix socket, peer) | favqulodda texnik ishlar |
| `zornavo_migrator` | sxema egasi (DDL) | faqat `prisma migrate deploy` (deploy vaqtida) |
| `zornavo_app` | faqat `SELECT/INSERT/UPDATE/DELETE`, `statement_timeout=30s` | api, worker (PgBouncer orqali) |
| `zornavo_readonly` | faqat `SELECT`, read-only tranzaksiyalar | analitika, hisobotlar |
| `zornavo_backup` | `pg_backup_start/stop`, `pg_monitor` | WAL-G base backup |
| `zornavo_exporter` | `pg_monitor` | postgres-exporter |
| `pgbouncer_auth` | faqat `pgbouncer.get_auth()` (superuser xeshlarini qaytarmaydi) | PgBouncer |

Parollarni almashtirish: `secrets.sh edit` → yangi qiymat → `deploy.sh production render` →
`docker compose ... exec postgres bash /docker-entrypoint-initdb.d/01-roles.sh` → `deploy.sh production up`.

## 3. Sirlar va kalitlar

### 3.1. Qoidalar

- Ochiq `.env` hech qachon git'ga, chat'ga, email'ga, tiket'ga yozilmaydi. CI (gitleaks + GitHub push protection) tekshiradi.
- Production sirlari faqat `infra/prod/secrets/<env>.env.sops` da (sops + age). Har bir fayl **kamida ikki** age kalitiga
  shifrlanadi: server kaliti va egasining offline kaliti.
- Serverda ochiq ko'rinish faqat `/run/zornavo/<env>/` da (tmpfs, `0700 deploy`) — reboot'da o'chadi va
  `zornavo-secrets@<env>.service` tomonidan qayta yaratiladi.
- Har bir token minimal huquq bilan (R2 tokenlari bucket bo'yicha, ikkinchi provayderda write-only kalit va h.k.).

### 3.2. age kalitlarini yaratish

```bash
# 1) Egasining offline kaliti (bir marta, internetga ulanmagan yoki ishonchli kompyuterda)
age-keygen -o zornavo-owner.agekey          # "Public key: age1..." ni yozib oling
# Fayl mazmunini parol menejeriga (masalan 1Password/Bitwarden "Secure note") va qog'ozga yozib, seyfda saqlang.
# Ideal: YubiKey + age-plugin-yubikey.

# 2) Server kaliti — bootstrap.sh /etc/zornavo/age.key ni yaratadi va public kalitini chiqaradi.

# 3) infra/.sops.yaml dagi ikkala public kalitni qo'ying, so'ng shifrlang:
infra/prod/secrets.sh encrypt production /tmp/production.env && shred -u /tmp/production.env

# Kalit qo'shish/almashtirish (yangi server yoki xodim ketganda):
sops --config infra/.sops.yaml updatekeys infra/prod/secrets/production.env.sops
```

### 3.3. Offline saqlanadigan tiklash kalitlari (ENG MUHIM)

Quyidagilar yo'qolsa backup'lar **hech qachon** ochilmaydi. Ular serverdan tashqarida, ikki joyda saqlanadi
(masalan: parol menejeri + seyfdagi qog'oz/shifrlangan USB):

| Kalit | Nima uchun |
| --- | --- |
| `WALG_LIBSODIUM_KEY` | PostgreSQL backup'lari va WAL'larni ochish |
| `RCLONE_CRYPT_PASSWORD`, `RCLONE_CRYPT_SALT` | ikkinchi provayderdagi media/shartnoma nusxalari |
| Egasining age kaliti | `*.env.sops` fayllarni ochish (server yo'qolganda) |
| `*.env.sops` fayllar nusxasi | GitHub ham yo'qolsa |
| Ikkinchi provayder read-only kaliti | favqulodda tiklash |
| Cloudflare va GitHub 2FA tiklash kodlari | hisobga kirish |

Har chorakda tekshiring: offline nusxa bilan `sops -d` ishlayaptimi va oylik tiklash sinovi muvaffaqiyatlimi.

### 3.4. Kim qaysi kalitga ega

| Kalit / kirish | Egasi (asosiy) | Zaxira | Qayerda |
| --- | --- | --- | --- |
| Cloudflare hisobi (Super Administrator) | Loyiha egasi | 2-ishonchli shaxs (alohida login) | parol menejeri + 2FA (hardware key) |
| GitHub organization owner | Loyiha egasi | 2-owner | 2FA majburiy |
| afzal.cloud panel | Loyiha egasi | — | 2FA |
| Server SSH (`deploy`) | Loyiha egasi, DevOps | — | shaxsiy kompyuter (ed25519, parol bilan) |
| GitHub deploy SSH kaliti | GitHub Environment secret | — | faqat GitHub |
| Server age kaliti | Server (`/etc/zornavo/age.key`) | — | server |
| Egasining age kaliti | Loyiha egasi | seyf | offline |
| `WALG_LIBSODIUM_KEY`, rclone crypt | sops faylda | egasi offline | 3.3 |
| SMS, to'lov tizimlari kabinetlari | Loyiha egasi / moliya | — | parol menejeri + 2FA |
| Telegram ops bot tokeni | sops faylda | — | — |

Xodim ketganda: uning SSH kaliti `authorized_keys` dan, GitHub/Cloudflare/Access'dan o'chiriladi, u ko'rgan barcha sirlar
almashtiriladi (3.5).

### 3.5. Sirlarni almashtirish (rotation)

| Nima | Qachon | Qanday |
| --- | --- | --- |
| JWT secret'lar | yiliga / sizib chiqqanda | `secrets.sh edit` → deploy (barcha foydalanuvchilar qayta kiradi) |
| DB parollari | yiliga / sizib chiqqanda | 2-bo'lim |
| R2 / S3 tokenlar | yiliga | yangi token → sops → deploy → eskisini o'chirish |
| SSH deploy kaliti | yiliga | yangi kalit `authorized_keys` ga → GitHub secret → eskisini o'chirish |
| `WALG_LIBSODIUM_KEY` | faqat sizib chiqqanda | yangi kalit bilan **yangi prefiks**ga to'liq backup; eski kalitni eski nusxalar muddati tugaguncha offline saqlang |

## 4. Hisoblar xavfsizligi — tekshiruv ro'yxati

Barcha hisoblar uchun: noyob uzun parol (parol menejeri), **2FA** (imkoni bo'lsa hardware key / passkey; SMS emas),
tiklash kodlari offline, umumiy (shared) login yo'q — har bir odamga alohida hisob.

**Asosiy email (barcha hisoblar bog'langan pochta) — birinchi navbatda!**
- [ ] 2FA (hardware key), tiklash telefoni/email'i yangilangan, eski sessiyalar tozalangan
- [ ] Domen pochtasi bo'lsa: SPF, DKIM, DMARC `p=reject`

**Cloudflare**
- [ ] 2FA (hardware key), har bir a'zo alohida, minimal rol (masalan DNS uchun faqat "DNS"), API tokenlar zonaga cheklangan
- [ ] Domain registrar lock / Registry lock, DNSSEC yoqilgan
- [ ] Audit log'ni oyda bir ko'rib chiqish; Notifications: SSL, DDoS, origin xatolari
- [ ] Zero Trust: Access ilovalari (admin, grafana, status), MFA talab qilinadi

**GitHub**
- [ ] Organization: barcha a'zolar uchun 2FA majburiy; base permission — Read
- [ ] `main` branch protection, required reviews, required status checks, force-push taqiqlangan
- [ ] Environment `production`: Required reviewers, "Prevent self-review", faqat `main`
- [ ] Secret scanning + push protection, Dependabot, CodeQL yoqilgan; GHCR paketlari private
- [ ] Shaxsiy access token'lar (PAT) — fine-grained, muddatli; eski token va SSH kalitlar tozalangan

**afzal.cloud**
- [ ] 2FA, panel kirishi IP bo'yicha cheklangan (imkon bo'lsa), API kalitlari minimal
- [ ] VNC/konsol paroli kuchli; snapshot/backup siyosati tekshirilgan

**SMS provayderlar (Eskiz, Playmobile, sms.onlinegroup.uz)**
- [ ] Kabinetlarda 2FA (bo'lsa) va kuchli parol, API foydalanuvchisi alohida
- [ ] Kunlik/oylik limit va balans ogohlantirishi (SMS-bombing va firibgarlikka qarshi), IP whitelist (server IP)

**To'lov tizimlari (Click, Payme, Uzum, xalqaro ekvayring) — monetizatsiya bosqichida**
- [ ] Merchant kabinetlarida 2FA, alohida operator hisoblari, IP whitelist
- [ ] Webhook imzo kalitlari sops'da; test va production kalitlari ajratilgan

**Boshqalar**
- [ ] Google Cloud (OAuth), Apple Developer, Google Play Console, Expo — 2FA, rollar minimal
- [ ] Telegram: ops bot egasining hisobida "Cloud password" (2FA), ops guruhi yopiq
- [ ] Backblaze/AWS: root hisobda 2FA (hardware), kundalik ish uchun IAM foydalanuvchi; billing alert

## 5. Server va konteyner amaliyoti

- Serverga faqat `deploy` foydalanuvchisi bilan kiriladi; `docker` guruhi root'ga teng — shu sababli SSH faqat kalit bilan.
- Imkon bo'lsa SSH'ni VPN/WireGuard yoki ofis IP'lariga cheklang (`SSH_ALLOW_FROM`); GitHub Actions uchun esa
  [self-hosted runner](https://docs.github.com/actions/hosting-your-own-runners) yoki Tailscale/WireGuard orqali kirish
  ko'rib chiqiladi.
- Docker paketlari avtomatik yangilanmaydi (konteynerlar to'xtamasligi uchun) — oyda bir texnik oynada
  `apt-get upgrade` va reboot (`/var/run/reboot-required`).
- auditd jurnallari: `ausearch -k zornavo_secrets`, `ausearch -k sshd`, `aureport --summary`.
- Hech qachon `docker compose ... config` natijasini (sirlar bilan) ulashmang.

### 5.1. Origin himoyasi va haqiqiy klient IP'si

Klient IP'si (rate-limit, audit, OTP cheklovlari) `CF-Connecting-IP` sarlavhasidan olinadi. Uni soxtalashtirib
bo'lmasligi uchun zanjir:

1. **Firewall** — 80/443 faqat Cloudflare IP'laridan (`server/cloudflare-ips.sh apply`, `DOCKER-USER`).
2. **Authenticated Origin Pulls (mTLS)** — `traefik/dynamic/tls.yml` `RequireAndVerifyClientCert`. CA fayli
   `AOP_CA_FILE` (standart `origin-pull-ca.pem`, `traefik/certs/` ichida); deploy.sh uni tls.yml'ga qo'yadi, fayl
   yo'q bo'lsa deploy to'xtaydi.
3. **Traefik** — `forwardedHeaders.trustedIPs` = Cloudflare; `cloudflare-only` middleware
   (`traefik/dynamic/cloudflare.yml`, websecure entrypoint'ida birinchi) TCP manzili Cloudflare oralig'ida
   bo'lmagan so'rovni 403 bilan rad etadi. Ro'yxatni yangilash:
   `server/cloudflare-ips.sh write-traefik prod/traefik/traefik.yml prod/traefik/dynamic/cloudflare.yml`.
4. **API** — `TRUSTED_PROXY_CIDRS` (standart: Traefik'ning qat'iy manzili `TRAEFIK_EDGE_IP`/32, `edge` tarmog'i
   `EDGE_SUBNET` = 172.30.10.0/24). `CF-Connecting-IP`/`X-Forwarded-For` faqat shu manzildan kelgan so'rovda
   hisobga olinadi — edge tarmog'idagi boshqa konteynerlar (web SSR va h.k.) uni soxtalashtira olmaydi.
   Mavjud serverda `edge` tarmog'i subnet'siz yaratilgan bo'lsa, bir marta
   `docker compose down && docker network rm zornavo_edge` qilib qayta ko'taring.

**Umumiy server — edge Caddy rejimi (`ZORNAVO_EDGE=caddy`, `docs/DEPLOY-SHARED-SERVER.md`).** 80/443 boshqa loyihaning
Caddy'sida, TLS o'sha yerda tugaydi, shuning uchun 1-2 qatlamlar (firewall, AOP) va `cloudflare-only` ishlatilmaydi.
O'rniga: Caddy sayt fayli (`prod/edge/zornavo.caddy.tmpl`) `X-Forwarded-For`/`X-Real-IP` ni bitta haqiqiy klient IP'si
bilan almashtiradi; `CF-Connecting-IP`/`CF-IPCountry` faqat so'rov Cloudflare oralig'idan kelganda o'tadi
(`EDGE_CLOUDFLARE=true`), aks holda o'chiriladi. `EDGE_CLOUDFLARE_STRICT=true` — Cloudflare'ni chetlab kelgan
so'rovlarga 403 (cloudflare-only o'rnini bosadi). Traefik `X-Forwarded-*` ga faqat `EDGE_PROXY_CIDRS` dan ishonadi,
rate limit `traefik/edge/ratelimit.yml` (X-Forwarded-For, depth 1). API `TRUSTED_PROXY_CIDRS` = Traefik IP + Caddy
tarmog'i (compose.edge.yml).

**Tavsiya: zonaga xos (per-zone) AOP sertifikati.** Cloudflare'ning global AOP sertifikati barcha Cloudflare
mijozlari uchun bir xil — boshqa Cloudflare hisobi o'z zonasini bizning origin IP'ga yo'naltirib mTLS'dan
o'tishi (bizning WAF/Access qoidalarimizni chetlab) mumkin. Productionda o'z CA'ingiz bilan zonaga xos
sertifikat ishlating:

```bash
# Ishonchli kompyuterda: CA va Cloudflare uchun mijoz sertifikati
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 3650 \
  -subj "/CN=zornavo-aop-ca" -keyout aop-ca.key -out zone-aop-ca.pem
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj "/CN=cloudflare-origin-pull" \
  -keyout aop-client.key -out aop-client.csr
openssl x509 -req -in aop-client.csr -CA zone-aop-ca.pem -CAkey aop-ca.key -CAcreateserial -days 825 -out aop-client.pem
# Cloudflare: SSL/TLS -> Origin Server -> Authenticated Origin Pulls -> zonaga xos sertifikat (aop-client.pem + key)
#   (yoki API: POST /zones/<zone_id>/origin_tls_client_auth) va yoqish.
# Serverga faqat CA (kalitsiz): /opt/zornavo/infra/prod/traefik/certs/zone-aop-ca.pem
# Sirlarda: AOP_CA_FILE=zone-aop-ca.pem, so'ng deploy.sh <env> up
```

`aop-ca.key` va `aop-client.key` serverga qo'yilmaydi (offline, 3.3-bo'limdagidek). Almashtirishda avval yangi
CA'ni qo'shing, Cloudflare'da yangi sertifikatni yoqing, so'ng eskisini olib tashlang.

### 5.2. Panellar va web: mock rejim

`USE_MOCKS` / `NEXT_PUBLIC_USE_MOCKS` / `EXPO_PUBLIC_USE_MOCKS` — API'siz namuna rejim (soxta OTP/TOTP, persona
sessiyasi):
- faqat aniq `true` bilan yoqiladi, standart o'chiq; prod compose'da `USE_MOCKS=false`, `NEXT_PUBLIC_USE_MOCKS=false`;
- `NODE_ENV=production`da `ALLOW_MOCKS_IN_PROD=true` bo'lmasa server ishga tushmaydi (instrumentation `exit 1`,
  middleware/layout ham xato beradi) — jim mock rejim yo'q;
- production build'da mock kodi bundle'ga kirmaydi (`ZORNAVO_MOCKS_COMPILED`, next.config.ts); demo image faqat
  `--build-arg ALLOW_MOCKS_IN_PROD=true` bilan. `zn_mock_session` cookie faqat mock rejimda qabul qilinadi;
- mobil: `production` profili mock bilan yig'ilmaydi (`app.config.ts`), ilova ham ishga tushishda rad etadi.

### 5.3. Monitoring

- cAdvisor Docker socket'ini (`/var/run`) ulamaydi: Docker API'ga faqat o'qish uchun `socket-proxy` orqali
  (`--docker=tcp://socket-proxy:2375`, proxy'da `INFO=1`). Docker containerd image store rejimida cAdvisor
  containerd socket'ini so'raydi — uni ham ulamang (root'ga teng); bu holda faqat cgroup metrikalari qoladi.
- API `/metrics` va `/health/details` — `METRICS_TOKEN` majburiy (≥ 32 belgi; compose `${METRICS_TOKEN:?}`,
  `secrets.sh check`, deploy.sh uzunligini tekshiradi). Prometheus uni `metrics_token` secret faylidan Bearer
  sifatida yuboradi (`credentials_file`).
- `TurnstileDisabled` alerti (`rules/security.yml`): `zornavo_turnstile_enabled == 0` — API captchasiz ishlayapti.
- `SWAGGER_ENABLED` productionda doim `"false"` (compose'da qattiq yozilgan).

### 5.4. PgBouncer TLS (DB alohida serverda)

Bitta serverda API ↔ PgBouncer trafigi faqat ichki `backend` tarmog'ida — TLS o'chiq. DB alohida serverga
ko'chganda trafik serverlar orasidan o'tadi — TLS **majburiy**:

1. DB serverda `infra/prod/pgbouncer/certs/server.crt` + `server.key` (git'ga kirmaydi, CI rsync ularni
   o'chirmaydi); `CN`/`subjectAltName` = DB serverning xususiy IP'si/nomi. Kalitni PgBouncer konteyner
   foydalanuvchisi o'qiy olsin (`chmod 0640`, mos guruh).
2. Sirlarda: DB serverda `PGBOUNCER_CLIENT_TLS=true` (deploy.sh `pgbouncer-tls.ini` ni `client_tls_sslmode = require`,
   TLS 1.2+ bilan yaratadi; sertifikat bo'lmasa deploy to'xtaydi), app serverda `PGBOUNCER_SSLMODE=require`
   (API `DATABASE_URL` va migratsiya URL'iga `sslmode=require`).
3. Sertifikatni tekshirish (MITM'ga qarshi) kerak bo'lsa: CA faylini api/migrate konteyneriga ulab, URL'ga
   `sslcert=<ca.pem>&sslaccept=strict` qo'shing (Prisma).

### 5.5. Deploy va lokal muhit

- Production deploy faqat `main` branch'idan: GitHub Environment "deployment branches" qoidasi + workflow'dagi
  `github.ref == 'refs/heads/main'` sharti (`deploy.yml`, `_deploy.yml`).
- Migratsiya alohida `zornavo-api-migrate` image'idan (Prisma CLI faqat unda; runtime api image'ida yo'q),
  `zornavo_migrator` roli bilan.
- `infra/dev/docker-compose.yml` portlari faqat `127.0.0.1` ga bog'langan.
- Imzolangan media havolalari `MEDIA_URL_TTL_SEC` standart 300 s.

### 5.6. Yuklangan fayllar antivirusi (ClamAV)

Yuklash: brauzer → Cloudflare R2 (presigned URL); worker asl faylni yuklab oladi va tekshiradi: hajm → magic bytes →
ffprobe → turi/davomiyligi chegaralari → **ClamAV** → arxiv (originals) → transkod. Zararli fayl rad etiladi va
yuklama o'chiriladi (`MALWARE_DETECTED`, `MalwareDetected` ogohlantirishi). Batafsil: [docs/CLAMAV.md](../docs/CLAMAV.md).

| | `CLAMAV_MODE=daemon` (standart) | `CLAMAV_MODE=ondemand` (kichik/umumiy server) |
| --- | --- | --- |
| clamd qayerda | alohida `clamav` konteyneri, doim ishlaydi | worker konteyneri ichida, faqat skan paytida |
| Doimiy RAM | ~1.0–1.5 GB | 0 (skan paytida ~1.0 GB, oxirgi skandan 5 daqiqa keyin bo'shaydi) |
| Birinchi skan kechikishi | yo'q | ~8–10 s (imzo bazasini yuklash), keyingilari issiq clamd'da |
| Imzo yangilanishi | konteyner ichidagi freshclam | worker taymeri: freshclam har `CLAMAV_UPDATE_HOURS` (6) soatda, ≥ 1 soat |

Xavfsizlik ikkala rejimda bir xil: **har fayl** skanerlanadi (kesh faqat aynan shu imzo bazasi versiyasi bilan toza
chiqqan aynan shu fayl uchun — SHA-256), **fail closed** (clamd ishga tushmasa, baza yo'q bo'lsa yoki javob kutilmagan
bo'lsa — vazifa qayta uriniladi, fayl hech qachon tekshiruvsiz o'tmaydi), zararli natija hech qachon "toza" sifatida
keshlanmaydi. Productionda daemon rejimida `CLAMAV_HOST` majburiy; ondemand rejimida worker ishga tushishda
`clamd`/`freshclam` va `CLAMAV_DB_DIR` yozilishini tekshiradi (bo'lmasa ishga tushmaydi). Imzo bazasi 3 kundan eski
bo'lsa — worker `/health` `degraded` va `WorkerClamavDbStale` ogohlantirishi.

## 6. Hodisaga javob (incident response)

**0. Tayyorgarlik:** aloqa ro'yxati (egasi, DevOps, yurist, afzal.cloud qo'llab-quvvatlash, Cloudflare, SMS/to'lov
provayderlari), shu hujjat va offline kalitlar joyi ma'lum.

**1. Aniqlash.** Belgilar: Telegram ogohlantirishlari, Cloudflare/GitHub xavfsizlik xatlari, gitleaks topilmasi,
g'ayrioddiy SMS sarfi, noma'lum login, auditd yozuvlari. Vaqt va dalillarni yozib boring (screenshot, log).

**2. Cheklash (birinchi 1 soat).**
- Sir sizib chiqdi → darhol o'sha sirni almashtiring (3.5) va eski kalitni provayderda bekor qiling; git tarixida bo'lsa
  ham **almashtirish shart** (tarixni tozalash yetarli emas).
- Hujum davom etmoqda → Cloudflare "Under Attack" rejimi, WAF'da IP/ASN/mamlakat bloklash, kerak bo'lsa
  `admin.zornavo.com` ni vaqtincha to'liq yopish (Access policy: Block).
- Server buzilgan deb gumon → serverni tarmoqdan uzmasdan oldin afzal.cloud'da **snapshot** (dalil uchun), so'ng
  firewall'da faqat o'z IP'ingizdan SSH qoldiring; `deploy` SSH kalitlari va GitHub deploy kalitini almashtiring.
- Akkaunt egallangan → parol + 2FA tiklash, barcha sessiyalarni chiqarish, API tokenlarni bekor qilish.

**3. Bartaraf etish.** Buzilgan serverni "tozalamang" — **yangi server** ko'taring (bootstrap + yangi age kaliti +
barcha sirlarni almashtirish), ma'lumotni buzilishdan oldingi nuqtaga PITR bilan tiklang (README → 7-bo'lim).
Zaiflik sababini (eskirgan paket, sizgan kalit, noto'g'ri sozlama) aniqlab tuzating.

**4. Tiklash.** Xizmatni bosqichma-bosqich oching, monitoringni kuchaytirib kuzating (48 soat), yangi to'liq backup oling.

**5. Xabar berish.** Shaxsiy ma'lumotlar sizib chiqqan bo'lsa — yurist bilan birga qonunda belgilangan muddatlarda
vakolatli organ (shaxsiy ma'lumotlar bo'yicha davlat reestri/nazorat organi) va zarar ko'rgan foydalanuvchilarni
xabardor qiling. To'lov ma'lumotlari bo'lsa — to'lov provayderlariga.

**6. Tahlil (post-mortem, 5 ish kuni ichida).** Nima bo'ldi, qachon aniqlandi, nima qilindi, nima o'zgaradi —
aybdor qidirmasdan; harakatlar ro'yxati egasi va muddati bilan.

### Tez-tez kerak bo'ladigan buyruqlar

```bash
# Kim kirgan / urinishlar
journalctl -u ssh --since "24 hours ago" | grep -Ei "accepted|failed"
fail2ban-client status sshd
# Ishlayotgan konteynerlar va image'lar (kutilmagan narsa bormi?)
docker ps --format '{{.Names}} {{.Image}} {{.Status}}'
# So'nggi deploylar
cat /opt/zornavo/state/production/history.log
# auditd: sirlar va SSH konfiguratsiyasiga murojaatlar
ausearch -k zornavo_secrets -i | tail -50
# Barcha trafikni vaqtincha to'xtatish (origin)
docker compose ... stop traefik
```
