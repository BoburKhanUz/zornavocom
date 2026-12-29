# Runbook: birinchi production deploy (tekshiruv ro'yxati)

Batafsil izohlar: `infra/README.md` (2–6, 11-bo'limlar), `infra/SECURITY.md` (3-bo'lim). Bu ro'yxat — tartib va
belgilash uchun; har bir qadam bajarilganda `[x]` qo'ying va sanani yozing. Avval **staging**da to'liq o'ting.

## 0. Hisoblar (bir marta)

- [ ] afzal.cloud: Ubuntu 24.04 VPS (16 vCPU / 32 GB / NVMe), snapshot yoqilgan, root SSH
- [ ] Cloudflare: `zornavo.com` zonasi (Pro yoki yuqori — WAF), R2 yoqilgan, Zero Trust (Access)
- [ ] Ikkinchi backup provayderi: Backblaze B2 yoki AWS S3 (object lock + versioning) — `infra/README.md` 11-bo'lim
- [ ] GitHub: repo, Environments (`production`, `staging`, `mobile`), GHCR private
- [ ] Telegram: ops bot (@BotFather) + yopiq guruh → `TELEGRAM_ALERT_BOT_TOKEN`, `TELEGRAM_ALERT_CHAT_ID`
- [ ] Sentry loyihalari (ixtiyoriy), Expo hisobi (`EXPO_TOKEN`)
- [ ] Ikkinchi super admin (four-eyes uchun) — kim ekanligi aniq

## 1. Kalitlar (offline, ishonchli kompyuterda)

```bash
# 1) Egasining sops/age kaliti (SECURITY.md 3.2) — parol menejeri + qog'oz, seyfda
age-keygen -o zornavo-owner.age.key
# 2) Mantiqiy backup uchun age kaliti (yopiq qismi serverga HECH QACHON qo'yilmaydi)
age-keygen -o zornavo-backup.age.key && age-keygen -y zornavo-backup.age.key     # -> BACKUP_AGE_RECIPIENTS
# 3) Tasodifiy sirlar
for k in POSTGRES_SUPERUSER_PASSWORD PG_MIGRATOR_PASSWORD PG_APP_PASSWORD PG_READONLY_PASSWORD PG_BACKUP_PASSWORD \
         PG_EXPORTER_PASSWORD PG_PGBOUNCER_AUTH_PASSWORD REDIS_PASSWORD MEILI_MASTER_KEY JWT_ACCESS_SECRET \
         JWT_REFRESH_SECRET OTP_SECRET CDN_SIGNING_SECRET METRICS_TOKEN WALG_LIBSODIUM_KEY RCLONE_CRYPT_PASSWORD \
         RCLONE_CRYPT_SALT GRAFANA_ADMIN_PASSWORD; do echo "$k=$(openssl rand -hex 32)"; done
echo "FIELD_ENCRYPTION_KEYS=1:$(openssl rand -base64 32)"; echo "FIELD_ENCRYPTION_ACTIVE_VERSION=1"
# 4) GitHub Actions deploy SSH kaliti
ssh-keygen -t ed25519 -f zornavo-deploy -C github-actions-deploy -N ""
```

- [ ] `WALG_LIBSODIUM_KEY`, `RCLONE_CRYPT_*`, `FIELD_ENCRYPTION_KEYS`, ikkala age yopiq kaliti — **offline nusxada**
  (ikki joyda). Bular yo'qolsa backup'lar va shifrlangan maydonlar tiklanmaydi.

## 2. Server

- [ ] `infra/README.md` 2-bo'lim, 1–3 qadam: `bootstrap.sh` (`SSH_PORT`, `CF_ONLY=true`), yangi terminalda `deploy`
  bilan kirish tekshirildi, root sessiya yopildi
- [ ] Bootstrap chiqargan **server age public kaliti** saqlandi
- [ ] `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` barmoq izi → GitHub `SSH_KNOWN_HOSTS` bilan solishtirildi

## 3. Sirlar (sops)

- [ ] `infra/.sops.yaml`: server public kaliti + egasining public kaliti
- [ ] `cp infra/prod/.env.prod.example /tmp/production.env` → barcha `change-me` va namunalar to'ldirildi
  (1-bosqichdagi qiymatlar, R2 tokenlari, `SECONDARY_*`, `BACKUP_AGE_RECIPIENTS`, `IMAGE_REGISTRY=ghcr.io/<owner>`,
  `SMS_PROVIDERS`, `ADMIN_ALLOWLIST` (ixtiyoriy), `WORKER_ENABLED=true`)
- [ ] `infra/prod/secrets.sh encrypt production /tmp/production.env && shred -u /tmp/production.env`
- [ ] `infra/prod/secrets.sh check production` → commit `infra/prod/secrets/production.env.sops`

## 4. Cloudflare

- [ ] **DNS** (`infra/README.md` 3-bo'lim jadvali), hammasi Proxied (to'q sariq): `zornavo.com`, `www`, `api`,
  `artist`, `leybl`, `label`, `admin`, `grafana`, `status` → server IP; `cdn` → R2 custom domain (bucket `zornavo-media`)
- [ ] **SSL/TLS**: Full (strict), Always Use HTTPS, HSTS (avval `max-age=300`, bir haftadan keyin 1 yil + preload),
  minimal TLS 1.2, TLS 1.3 yoqilgan
- [ ] **Origin sertifikati** (15 yil, `zornavo.com, *.zornavo.com`) → serverda `infra/prod/traefik/certs/origin.{pem,key}`
  (`chmod 600 origin.key`); `infra/server/fetch-origin-pull-ca.sh`; **Authenticated Origin Pulls** yoqilgan
  (zonaga xos sertifikat tavsiya — `infra/SECURITY.md` 5.1)
- [ ] **WAF**: managed rules, `/auth/*` rate limit, bot fight; **to'lov provayderlari va OnlineGroup IP'lari**
  `/billing/webhooks/*`, `/webhooks/sms/*` uchun Skip (WAF/bot) qoidasi — aks holda webhook'lar challenge oladi
- [ ] **Access (Zero Trust)**: `admin.zornavo.com`, `grafana.zornavo.com`, `status.zornavo.com` — faqat jamoa
  email'lari + qurilma/2FA talabi
- [ ] **R2**: bucket'lar `zornavo-originals`, `zornavo-media`, `zornavo-uploads`, `zornavo-backups` (CORS —
  `infra/README.md`), 3 token (ilova, backup, media read-only), `cdn.zornavo.com` kesh qoidalari
- [ ] Turnstile sayt kaliti (web) — keyin admin seyfiga (`security.turnstile`)

## 5. GitHub

- [ ] `infra/README.md` 6-bo'lim: Environment secrets (`SSH_HOST`, `SSH_PORT`, `SSH_USER`, `SSH_PRIVATE_KEY`,
  `SSH_KNOWN_HOSTS`), vars (`PUBLIC_API_URL`, `DEPLOY_PATH`), Required reviewers, branch protection (status
  checks: `Build, typecheck, lint, test`, `Infra tekshiruvlari`, `Image api` … `Image pg`, `Gitleaks (sirlar)`,
  `Trivy (fayl tizimi)`, `CodeQL`), Actions → Read-only token, Dependabot + secret scanning + push protection
- [ ] Repository variable `NEXT_PUBLIC_API_URL=https://api.zornavo.com`

## 6. Birinchi deploy

- [ ] Actions → Deploy → Run workflow → `production` (yoki `ssh deploy@<IP> /opt/zornavo/infra/prod/deploy.sh production deploy <sha>`)
- [ ] `./deploy.sh production status` — hamma `healthy`; `curl -s https://api.zornavo.com/health` → `{"status":"ok"}`
- [ ] Sirlarda `PG_IMAGE_TAG=<shu sha>` (postgres image'i yangilanganda o'zi qayta yaratilmasligi uchun — [deploy-rollback.md](deploy-rollback.md))
- [ ] Bir martalik: `dc exec postgres psql -U postgres -d zornavo -c "GRANT pg_read_all_data TO zornavo_backup"`
  (yangi klasterda init skript buni o'zi qiladi — tekshirish uchun `\du zornavo_backup`)
- [ ] Backup: `dc exec backup backup-now.sh` → `dc exec backup verify-restore.sh primary` → `dc exec backup logical-dump.sh`
  → `dc exec backup sync-secondary.sh wal` — Telegram'da ✅, Grafana "Backup yoshi" panelida 4 tur

## 7. Boshlang'ich ma'lumot va super admin (TOTP bilan)

Migratsiyalar va huquqiy hujjatlar deploy paytida avtomatik (`scripts/migrate.sh`). Ma'lumotnomalar (janrlar,
kayfiyatlar, `settings`, ruxsatlar, admin rollari, tariflar) va super admin — **bir marta** seed bilan (production'da demo
katalog yaratilmaydi: `NODE_ENV=production`):

```bash
# dc: deploy.sh bilan bir xil compose fayllari — `dc() { /opt/zornavo/infra/prod/deploy.sh production compose "$@"; }`
PW="$(sed -n 's/^PG_MIGRATOR_PASSWORD=//p' /run/zornavo/production/production.env)"
export DATABASE_URL="postgresql://zornavo_migrator:${PW}@pgbouncer:6432/zornavo_migrate?schema=public"
export SUPER_ADMIN_PASSWORD="$(openssl rand -base64 18)"
echo "Super admin paroli: ${SUPER_ADMIN_PASSWORD}"      # DARHOL parol menejeriga yozing
# `-e KEY` (qiymatsiz) — qiymat muhitdan olinadi, parol `ps`/shell tarixida ko'rinmaydi
dc --profile migrate run --rm --no-deps -T \
  -e DATABASE_URL -e SUPER_ADMIN_PASSWORD -e SUPER_ADMIN_EMAIL=owner@zornavo.com \
  migrate sh -c 'node_modules/.bin/ts-node --transpile-only prisma/seed.ts'
unset PW DATABASE_URL SUPER_ADMIN_PASSWORD
```

(Parolni o'sha zahoti parol menejeriga yozing; `SUPER_ADMIN_PHONE=+998...` bilan SMS orqali kirish ham mumkin.
Avval staging'da sinang — migrate image'da `ts-node` va `prisma/seed.ts` borligi `Image api-migrate` smoke'ida tekshiriladi.)

- [ ] `https://admin.zornavo.com` (Cloudflare Access orqali) → email + parol bilan kirish
- [ ] **TOTP enrolment**: panel 2FA sozlashni talab qiladi (`MFA_REQUIRED`) → QR kodni autentifikator ilovasida
  skanerlash → kodni tasdiqlash → keyingi kod bilan `verify` → **10 ta zaxira kodni** offline saqlash. (Tizimda hali
  birorta xodimda 2FA yo'qligi uchun birinchi super admin enrolment tokenisiz o'tadi — bootstrap qoidasi.)
- [ ] **Ikkinchi super admin (yagona admin bootstrap'i, I-2)**:
  1. Ikkinchi odam zornavo.com'da telefon raqami bilan ro'yxatdan o'tadi.
  2. Birinchi admin: admin → Xavfsizlik → **Adminlar** → "Admin qo'shish" → telefon/email + `super_admin` roli.
     So'rov to'rt ko'z (`admins.create`) sifatida yaratiladi; sahifada sariq **"Yagona admin rejimi (bootstrap)"** banneri ko'rinadi.
  3. Xavfsizlik → **To'rt ko'z tasdiqlari** → o'z so'rovingiz qatorida **"O'zim tasdiqlayman"** → step-up (TOTP)
     → tasdiq. Javobda bir martalik **enrolment token** chiqadi — uni ikkinchi adminga shaxsan topshiring (24 soat).
     Bu faqat tizimda `admins.create`/`roles.grant` ni tasdiqlay oladigan boshqa faol (2FA yoqilgan) xodim bo'lmaganda va
     siz yagona faol super admin bo'lsangiz ishlaydi; audit jurnalida `approval.bootstrap` va `approval.execute
     {bootstrap: true}` yoziladi, so'rov `approval_requests.bootstrap = true` bilan belgilanadi (DB CHECK boshqa amallarga ruxsat bermaydi).
     Xuddi shu tartib sezgir sozlamalarga (`settings.update`) ham amal qiladi: Sozlamalar → Saqlash → To'rt ko'z tasdiqlari
     → "O'zim tasdiqlayman". To'lov kalitlari (`integrations.update`) uchun ikkinchi admin baribir kerak.
  4. Ikkinchi admin token bilan TOTP sozlaydi. Shu zahoti bootstrap avtomatik tugaydi (`GET /admin/approval-requests/bootstrap`
     → `active: false`) va barcha four-eyes amallari (to'lov kalitlari, `sms_daily_budget`, keyingi adminlar ...) oddiy
     ikki admin qoidasi bilan ishlaydi.
  - Zaxira yo'l (UI ishlamasa): seed CLI'ni boshqa `SUPER_ADMIN_EMAIL` bilan qayta ishga tushirish, keyin enrolment token.
- [ ] Seed'dan keyin `SUPER_ADMIN_*` qiymatlari hech qayerda saqlanmaganini tekshiring (shell tarixi: `history -c`).

## 8. Integratsiyalar (admin → Integratsiyalar, `docs/INTEGRATIONS.md`)

Har biri saqlangandan keyin "Test" → `OK`.

- [ ] **SMS**: `sms.eskiz` (email, parol, from), `sms.playmobile`, `sms.onlinegroup` (`baseUrl`, API kalit, webhook sir);
  `sms_providers_order`; `sms_daily_budget` (four-eyes). OnlineGroup kabinetida webhook manzili:
  **`https://api.zornavo.com/webhooks/sms/onlinegroup`** (`docs/SMS.md` 5-bo'lim — IP ro'yxati, imzo)
- [ ] **To'lovlar** (four-eyes, ikkinchi super admin tasdiqlaydi) va merchant kabinetlaridagi callback manzillari:
  | Provayder | Seyf maydonlari | Merchant kabinetidagi URL |
  | --- | --- | --- |
  | Payme | `merchantId`, `key` (+ `testKey`) | `https://api.zornavo.com/billing/webhooks/payme` |
  | Click | `serviceId`, `merchantId`, `secretKey`, `merchantUserId` | Prepare: `https://api.zornavo.com/billing/webhooks/click/prepare`, Complete: `.../click/complete` |
  | Uzum | `serviceId`, `webhookLogin`, `webhookPassword`, `hmacSecret` | `https://api.zornavo.com/billing/webhooks/uzum/{check,create,confirm,reverse,status}` |
  | Octo (karta) | `shopId`, `secret`, `uniqueKey` | `https://api.zornavo.com/billing/webhooks/octo` |

  Har biri: avval test/sandbox rejim, minimal haqiqiy to'lov → obuna faollashdi → qaytarish (refund) sinovi.
  Provayderlar talab qilsa server/Cloudflare IP'larini ularga bering; ularning IP'larini WAF skip qoidasiga qo'shing.
- [ ] **Google** (`auth.google`): Google Cloud Console → OAuth consent screen (production, domen tasdiqlangan) → Client
  ID'lar: Web (`https://zornavo.com`, `https://artist.zornavo.com`, `https://leybl.zornavo.com` — authorized origins),
  iOS (bundle `com.zornavo.app`), Android (package + **EAS/Play App Signing SHA-1**) → `webClientId`, `iosClientId`,
  `androidClientId`
- [ ] **Apple** (`auth.apple`): Apple Developer → App ID `com.zornavo.app` (Sign in with Apple capability) → Services ID
  (web uchun, return URL'lar `https://zornavo.com/...` — web auth callback) → Key (Sign in with Apple, `.p8`) →
  `teamId`, `keyId`, `serviceId`, `privateKey` (.p8 matni). `.p8` faqat bir marta yuklab olinadi — offline nusxa.
- [ ] Mobil: App Store Connect ilova yozuvi, Google Play Console (ichki test treki), EAS credentials
  (`apps/mobile`, `.github/workflows/mobile.yml`, Environment `mobile` → `EXPO_TOKEN`); universal links
  (`https://zornavo.com/.well-known/apple-app-site-association`, `assetlinks.json`) web'da mavjudligini tekshiring
- [ ] **Push** (`push.expo`): Expo access token; iOS APNs kaliti va Android FCM — EAS credentials orqali
- [ ] **Telegram login** (`messaging.telegram`): @BotFather `/setdomain zornavo.com`
- [ ] **SMTP** (`email.smtp`), **Turnstile** (`security.turnstile` — `TurnstileDisabled` ogohlantirishi o'chadi)

## 9. Monitoring va yakuniy tekshiruv

- [ ] Grafana (`grafana.zornavo.com`) — "Zornavo — umumiy holat" ma'lumot ko'rsatmoqda; Prometheus → Status → Targets
  hammasi `UP`; Alertmanager → test ogohlantirish Telegram'ga keldi
  (`dc exec alertmanager amtool alert add test severity=warning --annotation=summary=test`)
- [ ] Uptime Kuma (`status.zornavo.com`): monitorlar `infra/README.md` 2-bo'lim, 7-qadam; sertifikat muddati
  bildirishnomasi yoqilgan
- [ ] Oxirgi foydalanuvchi sinovi: ro'yxatdan o'tish (SMS OTP), tinglash (HLS, CDN), premium xarid, artist yuklashi →
  transkodlash → nashr, admin moderatsiya
- [ ] Backup drill rejalashtirildi (chorakda — [backup-restore.md](backup-restore.md) 3-bo'lim), on-call jadvali
  ([on-call.md](on-call.md))
