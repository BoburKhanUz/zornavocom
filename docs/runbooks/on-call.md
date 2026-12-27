# Runbook: navbatchilik (on-call)

## Navbatchilikni qabul qilish (har hafta dushanba 10:00)

- [ ] Telegram ops guruhida bildirishnomalar yoqilgan (ovozli, "Do not disturb" istisnosi)
- [ ] Kirish ishlaydi: `ssh -p <port> deploy@<server>`, Cloudflare (Access + dashboard), Grafana, GitHub (Required
  reviewer), admin panel (TOTP), afzal.cloud paneli, R2
- [ ] Oldingi navbatchidan: ochiq hodisalar, o'chirilgan (silenced) ogohlantirishlar va sababi, rejalashtirilgan ishlar
- [ ] Alertmanager → Silences: muddati o'tgan yoki sababsiz silence yo'q
- [ ] So'nggi 7 kun: `cat /opt/zornavo/state/production/history.log | tail`, Sentry yangi xatolar trendi

## Har kuni (5 daqiqa)

- [ ] Grafana "Zornavo — umumiy holat": 5xx ulushi, p95, navbatlar, "Backup yoshi" (base < 26 soat, sync_wal < 3 soat)
- [ ] Telegram: kechasi kelgan ogohlantirishlar yopilganmi (resolved)
- [ ] Dead-letter navbati (admin → Ops → Failed jobs) — yangi vazifalar ko'rib chiqildi
- [ ] Disk: `df -h` (< 80%), SMS sarfi budjetga nisbatan (Grafana "SMS urinishlari/s")

## Har hafta

- [ ] Yakshanba mantiqiy dump o'tganmi (`LogicalBackupTooOld` yo'q; R2 `zornavo-backups/logical/production/`)
- [ ] Dependabot/Trivy/CodeQL topilmalari — CRITICAL/HIGH uchun issue
- [ ] `docker image prune` avtomatik (deploy.sh), lekin `docker system df` ni ko'z bilan tekshirish
- [ ] Uptime Kuma: oxirgi 7 kun mavjudligi (SLO maqsadi: API 99.5% oyiga)

## Har oy / chorak

- [ ] Oyning 3-kuni: `verify-restore.sh` natijasi Telegram'da ✅ (toq oy R2, juft oy ikkinchi provayder)
- [ ] Chorakda: to'liq drill (`infra/backup/drill.sh`, [backup-restore.md](backup-restore.md) 3-bo'lim) va RTO jadvalini yangilash
- [ ] Chorakda: rollback mashqi staging'da (`deploy.sh staging rollback`), Alertmanager test ogohlantirishi
- [ ] Yarim yilda: sirlar ro'yxati va egalari ([secret-rotation.md](secret-rotation.md)), offline kalitlar joyida (seyf)

## Ogohlantirish kelganda

1. Telegram'da javob: "olindi — <ism>" (2 daqiqa ichida, SEV1 uchun).
2. Ogohlantirishdagi `runbook` → [incident-response.md](incident-response.md) tegishli bo'limi.
3. 15 daqiqada hal bo'lmasa yoki SEV1 — ikkinchi odamni chaqiring (telefon). Ta'sir foydalanuvchilarga sezilarli bo'lsa —
   status sahifasida e'lon.
4. Ogohlantirish noto'g'ri/shovqinli bo'lsa — silence (muddat + sabab bilan), keyin qoidani tuzatish uchun PR
   (`infra/prod/monitoring/prometheus/rules/*.yml` + `rules/tests/`).

## Eskalatsiya va aloqalar

To'ldiring va shu faylda yoki parol menejerida saqlang (telefonlar git'ga yozilmasin — faqat kimligi):

| Kim | Qachon |
| --- | --- |
| Asosiy navbatchi / zaxira | har qanday ogohlantirish / 15 daq javob bo'lmasa |
| Texnik rahbar (DB/PITR qarori, ma'lumot yo'qolishi) | SEV1, PITR, ma'lumot yo'qolishi |
| Egasi / yurist | shaxsiy ma'lumot sizishi (`infra/SECURITY.md` 6-bo'lim) |
| afzal.cloud qo'llab-quvvatlash | server/tarmoq/disk nosozligi |
| Cloudflare (Enterprise bo'lsa — support), status: cloudflarestatus.com | R2/CDN/WAF |
| Eskiz, Playmobile, OnlineGroup | SMS |
| Payme, Click, Uzum, Octo texnik yordami | to'lov webhook'lari |

## Foydali buyruqlar

```bash
cd /opt/zornavo/infra/prod && ./deploy.sh production status
dc ps; dc logs --since 15m api worker
dc exec backup wal-g backup-list --pretty --detail
dc exec postgres psql -U postgres -d zornavo -c "select * from pg_stat_archiver"
dc exec redis redis-cli -a "$REDIS_PASSWORD" --no-auth-warning info memory | head
./deploy.sh production rollback
```
