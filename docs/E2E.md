# E2E testlar

| To'plam | Qayerda | Nima | Ishga tushirish |
|---|---|---|---|
| API e2e | `apps/api/test/*.e2e-spec.ts` | HTTP darajasida barcha endpoint guruhlari (real Postgres + Redis) | `pnpm --filter @zornavo/api test` (turbo `test` ichida) |
| **Ilovalararo smoke** | `apps/web/e2e-smoke/` | tinglovchi → artist → admin → bildirishnoma, 5 ta jarayon birga | **`pnpm e2e:smoke`** |
| Web listener | `apps/web/e2e/` | ro'yxatdan o'tish → tinglash → kutubxona (qo'lda ko'tarilgan serverlar) | `apps/web/e2e/README.md` |
| Studio | `apps/studio/e2e/` | reliz yuklash (S3 mos xotira bilan), leybl taklifi | `apps/studio/e2e/README.md` |
| Admin | `apps/admin/e2e/` | moderatsiya (enrolment), royalti, to'rt ko'z, sahifalar | `apps/admin/e2e/README.md` |

## `pnpm e2e:smoke`

Bitta buyruq: build'lar (worker, web, studio, admin — ketma-ket, `--concurrency=1`) → Playwright serverlarni o'zi
ko'taradi → ketma-ket uchta test → serverlar to'xtatiladi.

```bash
export TEST_DATABASE_URL='postgresql://zornavo:zornavo@localhost:5432/zornavo_test?schema=public'   # TOZALANADI
export TEST_REDIS_URL='redis://localhost:6379/15'
pnpm e2e:smoke                       # build + test
SMOKE_SKIP_BUILD=1 pnpm e2e:smoke    # build'lar tayyor bo'lsa
```

Kerak: PostgreSQL 16 + Redis (masalan `infra/dev/docker-compose.yml`), Node 22, Playwright Chromium
(`pnpm --filter @zornavo/web exec playwright install chromium`). Baza nomi `_test` bilan tugashi shart —
konfiguratsiya va seed boshqa bazada ishlashdan bosh tortadi.

### Jarayonlar va portlar

| Jarayon | Buyruq | Port (o'zgaruvchi) |
|---|---|---|
| API + seed | `apps/api/test/global-setup.ts` (migratsiyalar) → `apps/api/test/smoke-e2e-server.ts` | 57511 (`SMOKE_API_PORT`) |
| Test boshqaruv porti | o'sha jarayon, faqat `127.0.0.1`: `GET /mail?to=&template=` (dev mailer xotirasidan havola) | 57513 (`SMOKE_CTL_PORT`) |
| Worker | `apps/worker/dist/.../main.js`, `WORKER_QUEUES=domain-events,notifications`, cron o'chiq | 57512 (`SMOKE_WORKER_PORT`, `/health`) |
| Web | `next start` (`NEXT_PUBLIC_API_URL` ishga tushishda) | 3511 (`SMOKE_WEB_PORT`) |
| Studio | `next start` (`API_URL`) | 3512 (`SMOKE_STUDIO_PORT`) |
| Admin | `next start` (`API_URL`) | 3513 (`SMOKE_ADMIN_PORT`) |

Worker API `/health` javob berguncha kutadi (seed tugashi kerak). `SMOKE_DEBUG=1` — API va worker logi konsolga.
Natijalar (trace, xato skrinshotlari): `apps/web/test-results/smoke/`.

### Seed (`smoke-e2e-server.ts`)

- super admin: email + parol + TOTP (sir state faylida, test TOTP'ni o'zi hisoblaydi);
- artist foydalanuvchisi (email + parol, `artist_members.owner`) va artist;
- nashr etilgan trek, HLS varianti `ready` — `/tracks/:id/stream` 200 (imzolangan CDN havola; brauzerda audio
  yuklanmaydi, chunki CDN yo'q — smoke API kontraktini tekshiradi);
- shu artist yuborgan, moderatsiya navbatidagi reliz (albom + trek, audio tayyor);
- janr `pop` (studio qoralamasi uchun); `notification_quiet_hours` o'chiq (aks holda tungi vaqtda fan-out kechikadi).

### Testlar (`apps/web/e2e-smoke/smoke.spec.ts`, `describe.serial`)

1. **Tinglovchi (web):** ro'yxatdan o'tish (email) → tasdiqlash havolasi (boshqaruv portidan) → kirish → trekni
   tinglash (stream 200, `sig=`) → layk (`PUT /me/likes/tracks/:id`) → artistga obuna → qo'ng'iroqcha → inbox (bo'sh).
2. **Artist (studio):** email + parol bilan kirish → `/releases/new` → Single → sarlavha + janr → server qoralamasi
   (`POST /studio/releases` 201, `status: draft`) → `/releases` ro'yxatida ko'rinadi.
3. **Admin:** email + parol → TOTP → `/moderation` → relizni tasdiqlash (5 s qaytarish oynasidan keyin API
   `approved`) → worker: `release.published` → `release-fanout` → tinglovchi inboxida «yangi reliz» (o'qilmaganlar
   belgisi, matn artist nomi bilan), bosilganda `/album/:id` ochiladi; artistga `moderation_result` bildirishnomasi.

Tinglovchining inbox tekshiruvi admin tasdiqlagandan keyin bajariladi: yangi ro'yxatdan o'tgan foydalanuvchida
boshqa bildirishnoma manbai yo'q, shuning uchun 1-testda inbox bo'sh holati, 3-testda bildirishnoma tekshiriladi.

### Xotira

Beshta Node jarayoni + Chromium taxminan 2–3 GB. Build'lar ketma-ket (`SMOKE_BUILD_CONCURRENCY=1`), testlar
bitta worker'da (`workers: 1`) ketma-ket ishlaydi.
