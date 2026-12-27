# Runbook: sirlarni almashtirish (rotation)

Qoidalar: `infra/SECURITY.md` → 3-bo'lim (sops + age, kim qaysi kalitga ega, offline nusxalar). Bu hujjat — qadamlar.
Har rotatsiya: sababi, vaqti va kim bajargani `infra/SECURITY.md` dagi jurnalga (yoki ops kanaliga) yoziladi.

Infra sirlari (DB, Redis, JWT, OTP, CDN, maydon shifrlash, R2/S3, WAL-G) — **faqat sops** (`infra/prod/secrets.sh
edit production` → commit → deploy). Uchinchi tomon kalitlari (SMS, to'lov, OAuth, SMTP, push, captcha) — **admin
panel → Integratsiyalar** (seyf, `docs/INTEGRATIONS.md`); panel infra kalitlarini ko'rsatadi, lekin o'zgartirmaydi.

| Sir | Muntazam | Ta'sir | Bo'lim |
| --- | --- | --- | --- |
| `JWT_ACCESS_SECRET` | yiliga / sizib chiqqanda | barcha access tokenlar bekor (≤ 15 daq ichida refresh bilan tiklanadi) | 1 |
| `JWT_REFRESH_SECRET` | sizib chiqqanda | **barcha foydalanuvchilar qayta kiradi** | 1 |
| `OTP_SECRET`, `CDN_SIGNING_SECRET` | yiliga | jarayondagi OTP kodlari / imzolangan CDN havolalari yaroqsiz | 1 |
| `FIELD_ENCRYPTION_KEYS` | 2 yilda / sizib chiqqanda | yo'q (versiyali) | 2 |
| Provayder kalitlari (SMS, to'lov, OAuth ...) | provayder talabiga ko'ra | yo'q (seyf, darhol) | 3 |
| DB parollari, `REDIS_PASSWORD`, `MEILI_MASTER_KEY`, `METRICS_TOKEN` | yiliga | qisqa qayta ishga tushirish | 4 |
| R2/S3 tokenlari | yiliga | yo'q (ikki token bir vaqtda) | 5 |
| `WALG_LIBSODIUM_KEY`, `RCLONE_CRYPT_*`, backup age kaliti | faqat sizib chiqqanda | yangi backup zanjiri | 6 |
| Server age kaliti, SSH deploy kaliti | xodim ketganda / yiliga | yo'q | 7 |

## 1. JWT, OTP, CDN imzo kalitlari

API HS256 bitta `JWT_ACCESS_SECRET` bilan ishlaydi (ikki kalitli "grace" rejimi yo'q), refresh tokenlar bazada
`sha256(JWT_REFRESH_SECRET:secret)` sifatida saqlanadi.

```bash
openssl rand -hex 48                       # har bir kalit uchun alohida; access != refresh (env validatsiyasi tekshiradi)
infra/prod/secrets.sh edit production      # JWT_ACCESS_SECRET=...  (kerak bo'lsa JWT_REFRESH_SECRET, OTP_SECRET, CDN_SIGNING_SECRET)
git commit -am "secrets: rotate JWT access key" && git push   # → Deploy workflow, yoki serverda:
./deploy.sh production up
```

- Faqat **access** almashtirilsa: klientlar `401` oladi → refresh token bilan yangi access oladi (foydalanuvchi sezmaydi).
- **Refresh** almashtirilsa: barcha sessiyalar yaroqsiz — foydalanuvchilar qayta kiradi (OTP SMS xarajati! Budjetni
  vaqtincha oshiring va sokin vaqtni tanlang). Faqat sizib chiqqanda.
- `CDN_SIGNING_SECRET` — imzolangan HLS havolalari (qisqa muddatli) yaroqsiz bo'ladi, pleyer qayta so'raydi.
- Bitta foydalanuvchi/sessiyani bekor qilish uchun kalit almashtirish shart emas: admin → foydalanuvchi → blok yoki
  sessiyalar (`tokenVersion` oshadi).

## 2. Maydon shifrlash kaliti (`FIELD_ENCRYPTION_KEYS`)

Format: `FIELD_ENCRYPTION_KEYS=<versiya>:<base64 32 bayt>[,<versiya>:<base64 32 bayt>...]`,
`FIELD_ENCRYPTION_ACTIVE_VERSION=<versiya>`. Shifrlangan qiymat: `v<versiya>:<iv>:<tag>:<ciphertext>` (AES-256-GCM,
AAD = yozuv/maydon ID). Eski versiya bilan yozilganlar o'z kaliti bilan ochilaveradi — kalit **olib tashlanmaguncha**.

```bash
# 1) Yangi kalit qo'shish va faol qilish (eski kalit RO'YXATDA QOLADI):
openssl rand -base64 32
infra/prod/secrets.sh edit production
#   FIELD_ENCRYPTION_KEYS=1:<eski>,2:<yangi>
#   FIELD_ENCRYPTION_ACTIVE_VERSION=2
./deploy.sh production up        # api VA worker (ikkalasi ham shu env'ni o'qiydi) qayta ishga tushadi
```

2) Qaysi qatorlar hali eski versiyada:

```sql
SELECT 'mfa_factors' t, count(*) FROM mfa_factors WHERE secret_enc LIKE 'v1:%'
UNION ALL SELECT 'integration_secrets', count(*) FROM integration_secrets WHERE value_enc LIKE 'v1:%'
UNION ALL SELECT 'payment_methods', count(*) FROM payment_methods WHERE provider_token_enc LIKE 'v1:%'
UNION ALL SELECT 'payout_accounts', count(*) FROM payout_accounts WHERE details_enc LIKE 'v1:%'
UNION ALL SELECT 'partner_applications', count(*) FROM partner_applications WHERE payload_enc LIKE 'v1:%'
UNION ALL SELECT 'media_encryption_keys', count(*) FROM media_encryption_keys WHERE key_enc LIKE 'v1:%';
```

3) Qayta shifrlash: integratsiya sirlari — admin → Integratsiyalar'da qiymatni qayta saqlash (to'lov kalitlari —
four-eyes). Qolgan jadvallar uchun hozircha avtomatik skript **yo'q**: oddiy rotatsiyada qayta shifrlash shart emas
(eski kalit faqat o'qish uchun qoladi, yangi yozuvlar yangi kalit bilan). Kalit **sizib chiqqan** bo'lsa — har bir
qatorni `decrypt(eski)` → `encrypt(yangi)` bir xil AAD bilan qayta yozadigan bir martalik skript (`FieldEncryptionService`
orqali, migrate image'da `ts-node`) yozing va staging'da sinang; TOTP omillari uchun alternativa — xodimlarni qayta
ro'yxatdan o'tkazish (enrolment token).

4) Barcha sanoqlar 0 bo'lgach (va eski kalit bilan olingan backup'lar retention'dan chiqqach) eski versiyani
ro'yxatdan olib tashlang. **Eski kalitni offline saqlang**: PITR bilan eski holatga qaytsangiz, eski qatorlar shu
kalitni talab qiladi.

## 3. Provayder kalitlari (admin seyfi)

Kim: faqat `integrations.manage` (super admin) + 2FA tasdiqlangan sessiya + step-up (5 daq). To'lov kalitlari
(`payments.*`) — four-eyes: birinchi super admin `PUT` → `202 approvalRequest` → **boshqa** super admin tasdiqlaydi.

1. Provayder kabinetida yangi kalit yarating (eskisini hali o'chirmang).
2. admin → Integratsiyalar → provayder → yangi qiymat → saqlash (→ to'lov uchun tasdiq so'rovi).
3. "Test" tugmasi (`POST /admin/integrations/:id/test`): `OK` bo'lishi kerak (Playmobile, to'lov — lokal format tekshiruvi).
4. Barcha API/worker instansiyalari keshni darhol yangilaydi (`integrations:invalidate` Redis kanali; ≤ 30 s).
5. Haqiqiy trafik bilan tekshiring (SMS: o'zingizga OTP; to'lov: sandbox/minimal to'lov; Google/Apple: kirish),
   so'ng provayderda eski kalitni o'chiring.
6. Webhook sirlari (OnlineGroup `webhook_secret`, Payme/Click/Uzum/Octo kalitlari) almashtirilganda provayder
   kabinetidagi qiymat bilan bir vaqtda o'zgartiring — oraliqda `PaymentWebhookAuthFailures`/`SmsWebhookRejected`
   kutiladi; provayder qayta yuboradi.

Env'dagi zaxira qiymatlar (`ESKIZ_*`, `ONLINEGROUP_*` ...) seyfda qiymat bo'lsa ishlatilmaydi; seyfga o'tgach env'dan
olib tashlang (sops), aks holda seyf tozalansa eski env kalit qaytib keladi.

## 4. DB parollari, Redis, Meilisearch, METRICS_TOKEN

```bash
openssl rand -hex 32
infra/prod/secrets.sh edit production   # masalan PG_APP_PASSWORD=...
./deploy.sh production render           # /run/zornavo/.../secrets/* yangilanadi
# PostgreSQL'dagi parolni o'zgartirish (init skript faqat birinchi ishga tushishda ishlaydi):
dc exec postgres psql -U postgres -c "ALTER ROLE zornavo_app PASSWORD '<yangi>'"
./deploy.sh production up               # pgbouncer userlist + api/worker yangi parol bilan
```

Rollar: `zornavo_app`, `zornavo_migrator`, `zornavo_readonly`, `zornavo_backup`, `zornavo_exporter`, `pgbouncer_auth`
(`infra/prod/postgres/init/01-roles.sh`). `REDIS_PASSWORD` — Redis va barcha klientlar bir vaqtda (`deploy.sh up`,
~10 s navbat uzilishi). `METRICS_TOKEN` — API/worker va Prometheus secret fayli bir vaqtda (bitta `up`).

## 5. R2 / S3 tokenlari

Cloudflare → R2 → Manage API tokens: yangi token (o'sha bucket va huquqlar: `infra/README.md` → R2 bucket'lar) →
sops'da `APP_R2_*` / `BACKUP_R2_*` / `MEDIA_R2_RO_*` → `deploy.sh up` → `dc exec backup backup-now.sh` va yuklashni
sinang → eski tokenni o'chiring. Ikkinchi provayder (`SECONDARY_WO_*`, `SECONDARY_RO_*`) — xuddi shunday, so'ng
`sync-secondary.sh wal`.

## 6. Backup shifrlash kalitlari (faqat sizib chiqqanda)

- `WALG_LIBSODIUM_KEY`: yangi kalit + **yangi WAL-G prefiks** (`walg/production-2027` kabi, `compose.db.yml` →
  `WALG_S3_PREFIX`), darhol `backup-now.sh` va `verify-restore.sh primary`. Eski prefiks va eski kalit eski nusxalar
  muddati (12 oy) tugaguncha offline saqlanadi (o'sha davrga PITR kerak bo'lsa).
- `RCLONE_CRYPT_PASSWORD/SALT`: yangi kalit bilan yangi `media-crypt-<yil>` katalogiga to'liq nusxa.
- Backup age kaliti (mantiqiy dump): yangi juftlik `age-keygen`, `BACKUP_AGE_RECIPIENTS` ga yangi public kalit (eskisini
  olib tashlang), `logical-dump.sh` ni darhol ishga tushiring. Eski dump'lar eski kalit bilan ochiladi (8 hafta).

## 7. Server age kaliti, SSH kalitlari

- Yangi server / kalit almashtirish: `infra/.sops.yaml` ga yangi public kalit → `sops updatekeys
  infra/prod/secrets/production.env.sops` (offline kalit bilan) → eski kalitni olib tashlang → yana `updatekeys` →
  commit. **Muhim:** git tarixidagi eski shifrlangan fayllar eski kalit bilan ochiladi — kalit sizgan bo'lsa barcha
  ichki sirlarni ham almashtiring (1–6).
- SSH deploy kaliti: yangi `ssh-keygen -t ed25519` → serverda `authorized_keys` ga qo'shish → GitHub Environment secret
  `SSH_PRIVATE_KEY` → deploy sinovi → eski kalitni `authorized_keys` dan o'chirish.
- Xodim ketganda: uning SSH kaliti, GitHub/Cloudflare/afzal.cloud/provayder akkaunt huquqlari, admin paneldagi roli
  (admin → Adminlar → rol olib tashlash, sessiyalar bekor) va u bilgan sirlar (yuqoridagi jadval).
