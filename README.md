# ZoʻrNavo

O'zbekiston uchun musiqa streaming platformasi: web, iOS va Android ilovalari, san'atkor va leybl kabinetlari, admin panel.

| Qism | Manzil | Papka |
| --- | --- | --- |
| Tinglovchi web | zornavo.com | `apps/web` |
| San'atkor kabineti | artist.zornavo.com | `apps/studio` |
| Leybl kabineti | leybl.zornavo.com | `apps/studio` |
| Admin panel | admin.zornavo.com | `apps/admin` |
| API | api.zornavo.com | `apps/api` |
| Mobil ilova | App Store, Google Play | `apps/mobile` |

Texnik topshiriq: [docs/SPEC.md](docs/SPEC.md). Ishlab chiqish qoidalari: [CLAUDE.md](CLAUDE.md).

## Tez boshlash

```bash
cp .env.example .env
docker compose -f infra/dev/docker-compose.yml up -d
pnpm install
pnpm build
pnpm dev
```
