-- Tiklangan bazada sanity tekshiruvlari (verify-restore.sh).
-- Har bir qator "OK|INFO|FAIL <tavsif>" ko'rinishida; FAIL bo'lsa sinov muvaffaqiyatsiz.
\set QUIET on
\pset tuples_only on
\pset format unaligned

SELECT CASE WHEN count(*) > 0 THEN 'OK public jadvallar: ' || count(*)
            ELSE 'FAIL public sxemada jadval yo''q' END
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE';

-- Prisma migratsiyalari: muvaffaqiyatsiz yoki yarim qolgan migratsiya bo'lmasligi kerak.
SELECT CASE
         WHEN to_regclass('public._prisma_migrations') IS NULL THEN 'INFO _prisma_migrations yo''q (hali migratsiya qilinmagan)'
         ELSE 'OK _prisma_migrations mavjud'
       END;

SELECT format(
  'SELECT CASE WHEN count(*) = 0 THEN %L ELSE %L || count(*) END FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL',
  'OK yarim qolgan migratsiya yo''q', 'FAIL yarim qolgan migratsiyalar: ')
WHERE to_regclass('public._prisma_migrations') IS NOT NULL
\gexec

SELECT format(
  'SELECT ''INFO oxirgi migratsiya: '' || coalesce(max(migration_name), ''-'') FROM public._prisma_migrations')
WHERE to_regclass('public._prisma_migrations') IS NOT NULL
\gexec

-- Asosiy jadvallar o'qilishi (mavjud bo'lsa)
SELECT format('SELECT ''INFO %s: '' || count(*) FROM public.%I', t, t)
FROM unnest(ARRAY['users', 'artists', 'tracks', 'playlists', 'subscriptions', 'contract_signatures']) AS t
WHERE to_regclass('public.' || quote_ident(t)) IS NOT NULL
\gexec

-- Indekslar yaroqliligi
SELECT CASE WHEN count(*) = 0 THEN 'OK yaroqsiz indeks yo''q'
            ELSE 'FAIL yaroqsiz indekslar: ' || string_agg(indexrelid::regclass::text, ', ') END
FROM pg_index WHERE NOT indisvalid;

-- Ma'lumot sahifalari nazorat yig'indisi xatolari (data checksums yoqilgan)
SELECT CASE WHEN coalesce(sum(checksum_failures), 0) = 0 THEN 'OK checksum xatolari yo''q'
            ELSE 'FAIL checksum xatolari: ' || sum(checksum_failures) END
FROM pg_stat_database;

SELECT 'INFO baza hajmi: ' || pg_size_pretty(pg_database_size(current_database()));
