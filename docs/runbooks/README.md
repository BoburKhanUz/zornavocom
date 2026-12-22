# Zornavo — operatsion runbook'lar

| Hujjat | Qachon |
| --- | --- |
| [first-deploy.md](first-deploy.md) | Birinchi production (yoki yangi muhit) — DNS, Cloudflare, TLS, sops/age, integratsiyalar, webhook URL'lar, super admin + TOTP |
| [deploy-rollback.md](deploy-rollback.md) | Har bir reliz, rollback, forward-only migratsiyalar |
| [incident-response.md](incident-response.md) | Ogohlantirish keldi: API, DB, Redis, navbatlar, SMS, to'lov webhook'lari, R2 |
| [backup-restore.md](backup-restore.md) | RPO/RTO, PITR, mantiqiy dump, drill |
| [secret-rotation.md](secret-rotation.md) | JWT, maydon shifrlash kaliti, provayder kalitlari, DB parollari |
| [scaling.md](scaling.md) | API/worker replikalari, PgBouncer, PostgreSQL, Redis |
| [on-call.md](on-call.md) | Navbatchilik tekshiruv ro'yxatlari |

Ma'lumotnoma: `infra/README.md` (arxitektura, compose, Cloudflare), `infra/SECURITY.md` (xavfsizlik siyosati,
xavfsizlik hodisalari), `docs/SECURITY.md` (ilova xavfsizligi), `docs/SMS.md`, `docs/INTEGRATIONS.md`.

Ogohlantirish qoidalari: `infra/prod/monitoring/prometheus/rules/*.yml` (har birida `runbook` annotatsiyasi),
unit testlar: `rules/tests/` (`promtool test rules`).
