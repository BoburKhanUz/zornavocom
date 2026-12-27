-- Tinglovchi ilovalari (web + mobil) tekshiradigan funksiya bayroqlari (@zornavo/shared LISTENER_FLAGS).
-- Faqat ma'lumot qo'shiladi (sxema o'zgarmaydi); mavjud bo'lsa tegilmaydi. Admin "Flags" sahifasida o'chirilsa
-- GET /flags ularni `false` qaytaradi va funksiya klientlarda yashiriladi.
INSERT INTO "feature_flags" ("id", "key", "description", "enabled", "rollout_percent", "targeting", "is_public", "created_at", "updated_at")
VALUES
  (gen_random_uuid(), 'listener.charts', 'Tinglovchi: chartlar sahifasi (web + mobil)', true, 100, '{}'::jsonb, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'listener.moods', 'Tinglovchi: kayfiyatlar ro''yxati va sahifasi', true, 100, '{}'::jsonb, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'listener.lyrics', 'Tinglovchi: pleyerda qo''shiq matni', true, 100, '{}'::jsonb, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'listener.offline_downloads', 'Mobil: offline yuklab olish', true, 100, '{}'::jsonb, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
