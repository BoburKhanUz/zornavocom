# Zornavo — ishlab chiqish qoidalari

Zornavo — O'zbekiston uchun musiqa streaming platformasi. To'liq texnik topshiriq:
https://claude.ai/artifact/VinHXcFCv4UgAG15tX9ZqU (qisqa nusxasi: `docs/SPEC.md`).

## Monorepo
- pnpm workspaces + Turborepo, Node 22, TypeScript strict.
- `apps/api` — NestJS (Fastify adapter) + Prisma + PostgreSQL 16, BullMQ + Redis.
- `apps/worker` — navbatdagi vazifalar (FFmpeg HLS, royalti, bildirishnomalar).
- `apps/web` — tinglovchi web ilovasi (Next.js App Router), `zornavo.com`.
- `apps/studio` — artist va leybl kabinetlari (bitta Next.js, host bo'yicha menyu): `artist.zornavo.com`, `leybl.zornavo.com`.
- `apps/admin` — admin panel (Next.js), `admin.zornavo.com`.
- `apps/mobile` — React Native (Expo), iOS va Android.
- `packages/shared` — Zod sxemalar, enumlar, API turlari. Web, mobil va API kelishuvi shu yerda.
- `packages/brand` — brend tokenlari (ranglar, radiuslar, shriftlar) + `tokens.css`.
- `infra/` — Docker Compose (dev va prod), backup, monitoring.
- `design/sado-template/` — dastlabki UI shablon (faqat namuna sifatida, ishlab chiqarishda ishlatilmaydi).

## Qoidalar
- Foydalanuvchiga ko'rinadigan barcha matnlar i18n kalitlari orqali, 4 til: `uz-Latn` (asosiy), `uz-Cyrl`, `ru`, `en`.
- API kontraktlari `packages/shared`da Zod bilan yoziladi; API ham, klientlar ham shu sxemalardan foydalanadi.
- API xatolari doim `{ statusCode, code, message, details? }` ko'rinishida (`apiErrorSchema`).
- Hech qachon foydalanuvchi matnini `innerHTML`/`dangerouslySetInnerHTML` ga qo'ymang.
- Sozlanadigan qiymatlar (skip limiti, reklama chastotasi, narxlar) kodga yozilmaydi — `settings` jadvalidan o'qiladi.
- Maxfiy kalitlar faqat muhit o'zgaruvchilarida; yangi o'zgaruvchi qo'shilsa `.env.example` ga ham yozing.
- Brend: qora fon (`#09090b`) + oltin aksent (`#facc15`), Inter shrifti; qiymatlar `@zornavo/brand` dan.
- Kod va identifikatorlar inglizcha, izohlar va foydalanuvchi matnlari o'zbekcha bo'lishi mumkin.
- Har bir ilovada `build`, `typecheck`, `lint`, `test` skriptlari bo'lishi shart (turbo shu orqali ishlaydi).

## Lokal ishga tushirish
```bash
cp .env.example .env
docker compose -f infra/dev/docker-compose.yml up -d
pnpm install && pnpm build
pnpm dev
```
