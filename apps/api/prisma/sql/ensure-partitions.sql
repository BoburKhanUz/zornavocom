-- Oylik partitsiyalarni oldindan yaratadi (idempotent). DDL — faqat migrator roli bilan ishga tushiriladi
-- (scripts/migrate.sh har deploy'da va oyiga bir marta cron/worker job orqali), ilova roli bilan emas.
SELECT zv_ensure_monthly_partitions('play_events', 1, 12);
SELECT zv_ensure_monthly_partitions('ad_impressions', 1, 12);
SELECT zv_ensure_monthly_partitions('ad_clicks', 1, 12);
