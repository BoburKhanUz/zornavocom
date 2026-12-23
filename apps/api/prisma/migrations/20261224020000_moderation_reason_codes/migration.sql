-- Moderatsiya sabablari kodlari `REJECTION_REASONS` (packages/shared, admin panel) bilan moslashtiriladi.
-- Avval seed boshqa kodlar yozgan (poor_audio, bad_cover, ...) — admin yuborgan kod topilmay, qaror sababsiz
-- saqlanar va izohga "[low_audio_quality]" kabi xom kod tushardi. Idempotent: yangi kod allaqachon bo'lsa tegilmaydi.
UPDATE "moderation_reasons" o SET "code" = m.new_code, "updated_at" = now()
FROM (VALUES
  ('poor_audio', 'low_audio_quality'),
  ('bad_cover', 'cover_low_resolution'),
  ('wrong_metadata', 'metadata_incorrect'),
  ('copyright', 'copyright_infringement'),
  ('explicit_unmarked', 'explicit_not_marked'),
  ('prohibited_content', 'offensive_content')
) AS m(old_code, new_code)
WHERE o."code" = m.old_code
  AND NOT EXISTS (SELECT 1 FROM "moderation_reasons" x WHERE x."code" = m.new_code);

-- Seed'da bo'lmagan kodlar (faqat sabablar jadvali bo'sh bo'lmagan bazada — yangi o'rnatishda seed yozadi).
INSERT INTO "moderation_reasons" ("id", "code", "label_i18n", "target_types", "sort_order", "created_at", "updated_at")
SELECT gen_random_uuid(), v.code, v.label::jsonb,
       ARRAY['track', 'album', 'video', 'lyrics', 'comment', 'artist']::"ModerationTargetType"[], v.sort_order, now(), now()
FROM (VALUES
  ('cover_inappropriate', '{"uz-Latn":"Muqova nomaqbul","uz-Cyrl":"Муқова номақбул","ru":"Недопустимая обложка","en":"Inappropriate cover"}', 2),
  ('spam', '{"uz-Latn":"Spam","uz-Cyrl":"Спам","ru":"Спам","en":"Spam"}', 8)
) AS v(code, label, sort_order)
WHERE EXISTS (SELECT 1 FROM "moderation_reasons")
  AND NOT EXISTS (SELECT 1 FROM "moderation_reasons" x WHERE x."code" = v.code);
