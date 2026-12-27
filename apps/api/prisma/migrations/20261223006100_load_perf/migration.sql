-- Yuk sinovi (docs/LOAD-TESTING.md) topgan indekslar. Faqat qo'shimcha (expand): jadval/ustun o'zgarmaydi.
-- Prisma ifodali va partial indekslarni sxemada ifodalamaydi (drift tekshiruvi ularni e'tiborsiz qoldiradi).
-- Katta bazada qulfsiz qurish kerak bo'lsa — shu indekslarni oldindan `CREATE INDEX CONCURRENTLY ...` bilan
-- qo'lda yaratib qo'ying (IF NOT EXISTS sabab migratsiya ularni qayta qurmaydi).

-- 1) DB qidiruv zaxirasi (Meilisearch ishlamaganda): SearchService `translate(lower(col), <apostroflar>, '')`
--    ifodasi bo'yicha `ILIKE '%q%'`, `q <% col` (word_similarity) va qisqa so'rovlar uchun `LIKE 'q%'` qiladi.
--    Avvalgi `title gin_trgm_ops` indekslari bu ifodaga mos kelmasdi → 200k trekda ketma-ket skaner (2–8 s).
--    Apostroflar ro'yxati search.service.ts dagi APOSTROPHES_SQL bilan AYNAN bir xil bo'lishi shart.
CREATE INDEX IF NOT EXISTS "tracks_title_search_trgm" ON "tracks" USING gin (translate(lower("title"::text), 'ʻʼ‘’`´''', '') gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "albums_title_search_trgm" ON "albums" USING gin (translate(lower("title"::text), 'ʻʼ‘’`´''', '') gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "artists_name_search_trgm" ON "artists" USING gin (translate(lower("name"::text), 'ʻʼ‘’`´''', '') gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "playlists_title_search_trgm" ON "playlists" USING gin (translate(lower("title"::text), 'ʻʼ‘’`´''', '') gin_trgm_ops);

-- 2) "Yangi relizlar" (bosh sahifa bo'limi / /new-releases): published albomlar release_date bo'yicha.
--    Avval 50k albomda to'liq skaner + saralash (~425 ms), indeks bilan ~0.1 ms.
CREATE INDEX IF NOT EXISTS "albums_published_release_date_idx" ON "albums" ("release_date" DESC NULLS LAST, "published_at" DESC, "id")
  WHERE "status" = 'published' AND "deleted_at" IS NULL;
