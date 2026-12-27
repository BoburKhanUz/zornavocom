-- drill.sh uchun sintetik yozuvlar. O'zgaruvchilar: :phase (A|B|C|report), :rows (play_events soni).
--   A — base backup'dan OLDIN: foydalanuvchilar + play_events (bir necha oylik partitsiyalarga)
--   B — base backup'dan KEYIN, restore point'dan oldin (faqat WAL orqali tiklanadi)
--   C — restore point'dan keyin "xato" o'zgarishlar: butun oy partitsiyasini DELETE, foydalanuvchilarni o'chirish/UPDATE
-- Ilova sxemasi (users, tracks, play_events) bo'lmasa, o'zining drill_* jadvallari bilan ishlaydi.
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned
SET client_min_messages = warning;

SELECT to_regclass('public.play_events') IS NOT NULL AND to_regclass('public.users') IS NOT NULL AS app_schema \gset

\if :app_schema
\else
CREATE TABLE IF NOT EXISTS drill_users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS drill_play_events (id uuid NOT NULL DEFAULT gen_random_uuid(), occurred_at timestamptz NOT NULL,
  user_id uuid NOT NULL, duration_listened_ms int NOT NULL, PRIMARY KEY (id, occurred_at)) PARTITION BY RANGE (occurred_at);
SELECT format('CREATE TABLE IF NOT EXISTS %I PARTITION OF drill_play_events FOR VALUES FROM (%L) TO (%L)',
              'drill_play_events_' || to_char(m, 'YYYY_MM'), m, m + interval '1 month')
FROM generate_series(date_trunc('month', now() - interval '1 month'), date_trunc('month', now() + interval '1 month'), interval '1 month') m
\gexec
\endif

SELECT :'phase' = 'A' AS is_a, :'phase' = 'B' AS is_b, :'phase' = 'C' AS is_c, :'phase' = 'report' AS is_report \gset

\if :app_schema
  \set users users
  \set events play_events
\else
  \set users drill_users
  \set events drill_play_events
\endif

\if :is_a
  \set nusers 500
  \set offset_days 35
\elif :is_b
  \set nusers 100
  \set offset_days 3
\else
  \set nusers 0
  \set offset_days 0
\endif

\if :is_c
-- "Xato": o'tgan oy partitsiyasidagi hamma hodisa o'chirildi, 25 foydalanuvchi o'chirildi, qolganlari buzildi.
DELETE FROM :"events" WHERE occurred_at < date_trunc('month', now());
DELETE FROM :"users" WHERE id IN (SELECT id FROM :"users" ORDER BY created_at, id LIMIT 25);
UPDATE :"users" SET display_name = 'BUZILGAN', updated_at = now();
SELECT 'drill C: oxirgi oy hodisalari o''chirildi, users buzildi';
\elif :is_report
SELECT 'users=' || (SELECT count(*) FROM :"users") || ' ' || :'events' || '=' || (SELECT count(*) FROM :"events");
SELECT '  ' || relname || '=' || n FROM (
  SELECT c.relname, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I', c.relname), false, true, '')))[1]::text::bigint AS n
  FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
  WHERE i.inhparent = :'events'::regclass) p
WHERE n > 0 ORDER BY relname;
\else
-- Foydalanuvchilar
\if :app_schema
INSERT INTO users (id, display_name, updated_at)
SELECT gen_random_uuid(), 'drill-' || :'phase' || '-' || g, now() FROM generate_series(1, :nusers) g;
\else
INSERT INTO drill_users (display_name) SELECT 'drill-' || :'phase' || '-' || g FROM generate_series(1, :nusers) g;
\endif
-- Tinglash hodisalari: A — o'tgan va joriy oy (2 partitsiya), B — so'nggi 3 kun
\if :app_schema
WITH u AS (SELECT array_agg(id) a FROM users),
     t AS (SELECT coalesce(array_agg(id), ARRAY[gen_random_uuid()]) a, coalesce(min(duration_ms), 180000) d FROM tracks)
INSERT INTO play_events (occurred_at, client_event_id, user_id, track_id, rights_holder_type, rights_holder_id,
                         duration_listened_ms, track_duration_ms, counted, source)
SELECT least(now() - make_interval(secs => random() * 86400 * :offset_days), now()),
       gen_random_uuid(),
       u.a[1 + (g % cardinality(u.a))],
       t.a[1 + (g % cardinality(t.a))],
       'artist', gen_random_uuid(),
       (random() * t.d)::int, t.d, random() > 0.3, 'other'
FROM generate_series(1, (:rows / 2)::int) g, u, t;
\else
WITH u AS (SELECT array_agg(id) a FROM drill_users)
INSERT INTO drill_play_events (occurred_at, user_id, duration_listened_ms)
SELECT least(now() - make_interval(secs => random() * 86400 * :offset_days), now()), u.a[1 + (g % cardinality(u.a))], (random() * 200000)::int
FROM generate_series(1, (:rows / 2)::int) g, u;
\endif
SELECT 'drill ' || :'phase' || ': users=' || (SELECT count(*) FROM :"users") || ' ' || :'events' || '=' || (SELECT count(*) FROM :"events");
\endif
