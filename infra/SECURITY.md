# Zornavo — xavfsizlik siyosati va tekshiruv ro'yxati

Bu hujjat infratuzilma xavfsizligi, hisoblar himoyasi, kalitlar egaligi va hodisalarga javob tartibini belgilaydi.
Texnik sozlash: [README.md](README.md).

## 1. Himoya qatlamlari (qisqacha)

| Qatlam | Nima qilingan |
| --- | --- |
| Chekka (Cloudflare) | DDoS, WAF managed rules, rate limiting (`/auth/*`), bot himoyasi, admin/monitoring uchun **Cloudflare Access** (MFA) |
| Origin | 80/443 faqat Cloudflare IP'laridan (ipset + `DOCKER-USER`, haftalik yangilanadi), **Authenticated Origin Pulls** (mTLS — Cloudflare sertifikatisiz TLS ulanish rad etiladi), TLS 1.2+ va faqat AEAD shifrlar, HSTS va xavfsizlik sarlavhalari |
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
