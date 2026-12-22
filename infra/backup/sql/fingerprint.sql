-- Bazaning "barmoq izi": public sxemadagi har bir jadval (oddiy, partitsiyalangan ota-jadval va har bir partitsiya)
-- uchun qatorlar soni + barcha qatorlar matnining md5 yig'indisi. drill.sh manba va tiklangan bazada bajarib,
-- natijalarni qatorma-qator solishtiradi. Format: "<jadval>|<tur>|<qatorlar>|<md5>" (jadval nomi bo'yicha saralangan).
-- Faqat sinov/drill uchun: katta production bazada butun jadvalni o'qiydi.
\set QUIET on
\pset tuples_only on
\pset format unaligned

SELECT format(
  'SELECT %L || ''|'' || %L || ''|'' || count(*) || ''|'' || md5(coalesce(string_agg(t::text, E''\n'' ORDER BY t::text COLLATE "C"), '''')) FROM %I.%I t',
  c.relname,
  CASE WHEN c.relkind = 'p' THEN 'partitioned'
       WHEN c.relispartition THEN 'partition'
       ELSE 'table' END,
  n.nspname, c.relname)
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
ORDER BY c.relname COLLATE "C"
\gexec
