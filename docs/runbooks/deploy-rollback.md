# Runbook: deploy va rollback

Asosiy mexanizm: `infra/prod/deploy.sh` (serverda), `.github/workflows/deploy.yml` + `_deploy.yml` (CI). Image'lar
**git SHA bo'yicha tag**lanadi: `ghcr.io/<owner>/zornavo-{api,api-migrate,worker,web,studio,admin,pg}:<sha>`
(+ `:main`). Joriy/oldingi tag: `/opt/zornavo/state/<env>/image-tag.env`, `previous-tag`, `history.log`.

## 1. Oddiy deploy (main → staging → production)

1. PR → CI yashil: `CI natijasi` (`Test <guruh>`, `Infra tekshiruvlari`, `Image <nom>` — build + smoke + Trivy + SBOM),
   `Gitleaks`, `Trivy (fayl tizimi)`, `CodeQL`. PR'da faqat o'zgargan qism va unga bog'liq guruhlar tekshiriladi
   (`infra/ci/ci-plan.sh`; noma'lum fayl — hammasi), keyingi yuklashlarda — oxirgi yashil commit'dan beri o'zgargani
   (`infra/ci/ci-base.sh`), o'zgarmagan image qayta yig'ilmaydi. Hamma test — main'ga push'da; testlar va image'lar
   to'liq — har kecha 02:17 da (Actions → CI). Emulyator sinovi (Actions → Android APK) — har kecha 00:47 da.
2. Merge → `Deploy` workflow: image'lar GHCR'ga (provenance + SBOM attestatsiya), non-root/HEALTHCHECK tekshiruvi,
   Trivy CRITICAL = to'xtash.
   **Tez yo'l:** CI branch'da tekshirgan image tarkib tegi bilan (`src-<hash>`, `infra/ci/image-src-tag.sh`) GHCR'ga
   yuklanadi. Merge'dan keyin fayllar va build argumentlari aynan bir xil bo'lsa, deploy uni qayta yig'maydi — faqat
   `<sha>` tegini qo'yadi va tekshiruvlarni takrorlaydi. Shuning uchun CI yashil bo'lgach merge qilish eng tez yo'l.
   Hammasini keshsiz qayta yig'ish (masalan Trivy bazaviy image'da CRITICAL topsa): Actions → Deploy → Run workflow →
   `rebuild`. Tayyor image ham branch'ga push huquqi bor odam/bot kodidan chiqadi: bu huquqni faqat ishonchlilarga bering.
3. Staging (agar `vars.STAGING_ENABLED == 'true'`) avtomatik; production — Environment "Required reviewers" tasdig'i.
4. Serverda `deploy.sh production deploy <sha>`: sirlarni render → `pull` (api-migrate ham) → `postgres`, `pgbouncer`
   → **migratsiya** (`zornavo-api-migrate`, `zornavo_migrator`, PgBouncer session pool) → `up -d` → healthcheck'lar
   (`HEALTH_TIMEOUT=300`) → muvaffaqiyat: `previous-tag` yangilanadi, Telegram ✅.
5. CI tashqi tekshiruv: `https://api.zornavo.com/health`; xato bo'lsa avtomatik `deploy.sh rollback`.

Deploydan keyingi 15 daqiqa: Grafana "Zornavo — umumiy holat" (5xx, p95, navbatlar), Sentry yangi xatolar, Telegram.

## 2. Migratsiyalar — faqat oldinga (forward-only)

- Prisma `migrate deploy` qaytarilmaydi; rollback **faqat image'larni** qaytaradi, baza yangi sxemada qoladi.
- Shuning uchun har bir migratsiya **expand → contract**:
  1. *expand* (N-reliz): yangi ustun/jadval/indeks qo'shiladi, `NULL`able yoki default bilan; eski kod ham ishlaydi;
     katta jadvalda indeks — `CREATE INDEX CONCURRENTLY` (alohida migratsiya, `-- prisma: no transaction` emas,
     balki qo'lda SQL migratsiya fayli); `NOT NULL` — avval `CHECK ... NOT VALID` + `VALIDATE`.
  2. kod yangi ustunga yozadi va o'qiydi (N+1), backfill — worker vazifasi yoki partiyalab SQL;
  3. *contract* (N+2 yoki keyinroq): eski ustun/jadval o'chiriladi — faqat N+1 hamma joyda barqaror bo'lgandan keyin.
- Taqiqlangan (bitta relizda): ustunni qayta nomlash/o'chirish, turini o'zgartirish, `NOT NULL` qo'shish eski kod
  yozmaydigan ustunga. PR review'da `apps/api/prisma/migrations/*/migration.sql` alohida ko'rib chiqiladi.
- Xavfli migratsiyadan oldin: `dc exec backup backup-now.sh --permanent --no-retention` (o'chirilmaydigan nusxa) va
  vaqtni yozib qo'ying (PITR maqsadi).
- `play_events`/`ad_*` partitsiyalari: `scripts/migrate.sh` har deployda `ensure-partitions.sql` (oldingi 1 + keyingi 12 oy).

## 3. Rollback (ilova, DB saqlanadi)

```bash
ssh deploy@<server>
cd /opt/zornavo/infra/prod
./deploy.sh production status            # joriy va oldingi tag
./deploy.sh production rollback          # previous-tag ga qaytadi (migratsiya ishlamaydi)
# yoki aniq versiyaga (history.log dan):
./deploy.sh production deploy <oldingi-sha>   # migrate deploy "no pending" — xavfsiz
```

- Rollback faqat oxirgi reliz expand/contract qoidasiga amal qilgan bo'lsa xavfsiz (eski kod yangi sxemada ishlaydi).
- Agar migratsiya buzuq (ma'lumot yo'qoldi yoki eski kod umuman ishlamaydi): **qaytarish migratsiyasini yangi reliz
  sifatida** yozing (forward fix) yoki oxirgi chora — PITR migratsiyadan oldingi vaqtga
  ([backup-restore.md → 4.1](backup-restore.md#41-pitr-notogri-delete-yomon-migratsiya--asosiy-yol)).
- Deploy migratsiya bosqichida yiqilsa: deploy.sh eski tag'ni qaytaradi, ilovalar qayta ishga tushmaydi (eski versiya
  ishlashda davom etadi). Baza holatini tekshiring: `dc exec postgres psql -U postgres -d zornavo -c "select
  migration_name, finished_at, rolled_back_at, logs from _prisma_migrations order by started_at desc limit 3"`.
  Yarim qolgan migratsiya: sababini tuzating, keyin `prisma migrate resolve --rolled-back <nom>` (migrate image'da)
  va qayta deploy.

### Faqat bitta xizmatni qaytarish

Hamma image bir xil SHA bilan chiqadi; bitta xizmatni boshqa versiyada ushlash uchun compose override:

```bash
# masalan, web'ni eski versiyada qoldirish (vaqtincha):
cat > /opt/zornavo/state/production/override.yml <<'EOF'
services:
  web:
    image: ghcr.io/<owner>/zornavo-web:<eski-sha>
EOF
dc -f /opt/zornavo/state/production/override.yml up -d web
```

Override'ni keyingi deploydan oldin olib tashlang (deploy.sh uni o'qimaydi).

### zornavo-pg image (postgres + backup)

`compose.db.yml`: `zornavo-pg:${PG_IMAGE_TAG:-${IMAGE_TAG}}`. `deploy.sh` yangi image ishlab turgani bilan
aynan bir xil bo'lsa eski tegni qoldiradi va postgres'ga tegmaydi. Image haqiqatan o'zgarsa (`infra/backup/**` yoki
haftalik bazaviy yangilanish) postgres **qayta yaratiladi** (~10–30 s uzilish). Bu vaqtni o'zingiz tanlash uchun sirlarda
`PG_IMAGE_TAG=<sha>` qo'ying va uni faqat `infra/backup/**` o'zgarganda, sokin vaqtda yangilang.

## 4. Konfiguratsiya / sir o'zgarishi (image o'zgarmaydi)

```bash
infra/prod/secrets.sh edit production     # lokal, offline age kalit bilan → commit → push
# CI rsync + deploy (yoki serverda):
./deploy.sh production up                 # render + up -d (o'zgargan konteynerlar qayta yaratiladi)
```

Settings jadvalidagi qiymatlar (skip limiti, reklama chastotasi, narxlar, `sms_daily_budget`, ...) — admin panelda,
deploy kerak emas (four-eyes kalitlari ikkinchi admin tasdig'ini talab qiladi).

## 5. Deploy muzlatish va favqulodda deploy

- Juma 16:00 dan keyin va bayram oldidan — faqat hotfix.
- Hotfix: `hotfix/*` branch → PR → CI → merge → odatdagi deploy (CI'ni chetlab o'tish YO'Q). Shoshilinch holatda
  ham Required reviewers saqlanadi — ikkinchi odam telefonda tasdiqlaydi.
- GitHub ishlamasa: lokalda image'ni build qilib GHCR'ga qo'lda push qilish **taqiqlangan** (provenance yo'q);
  o'rniga oxirgi yaxshi tag'ga `deploy.sh rollback`.

## 6. Tekshiruv ro'yxati (deploy egasi)

- [ ] CI yashil, Trivy CRITICAL yo'q, migratsiyalar expand-only (yoki contract — eski kod allaqachon olib tashlangan)
- [ ] Katta migratsiya bo'lsa: `backup-now.sh --permanent`, sokin vaqt, jadval qulflari tekshirilgan
- [ ] Production tasdig'i → Telegram ✅ → `deploy.sh status` → Grafana 15 daqiqa
- [ ] Muammo bo'lsa: `deploy.sh rollback` (≤ 2 daqiqa), so'ng [incident-response.md](incident-response.md)
