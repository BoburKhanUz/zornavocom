-- Zornavo — yuk sinovi (load test) uchun sintetik ma'lumotlar to'plami.
--
-- Ishga tushirish (faqat infra/load/seed/seed.sh orqali; to'g'ridan-to'g'ri ham bo'ladi):
--   psql "$LOAD_DATABASE_URL" -v ON_ERROR_STOP=1 -v scale=1 -f infra/load/seed/seed.sql
--
-- Xavfsizlik: baza nomi `_load` bilan tugamasa skript darhol to'xtaydi (prod/dev/test bazalarini bosib
-- ketmaslik uchun). Ma'lumotlar deterministik: identifikatorlar `zl_seed.uid(prefiks, n)` (md5 asosida,
-- UUIDv4 ko'rinishida), tasodifiy qiymatlar `zl_seed.h(kalit)` (md5 → [0,1)). k6 ssenariylari xuddi shu
-- formula bilan ID'larni hisoblaydi (infra/load/k6/lib/ids.js) — alohida ID fayli kerak emas.
--
-- Hajm (scale=1): 100k foydalanuvchi, 20k artist, 50k albom (2 yil tarix), 200k trek, 600k audio asset,
-- 5M play_events (oxirgi 60 kun, oylik partitsiyalar), 2M like, 1M follow, 150k pleylist (3M trek qatori),
-- 200 tahririy to'plam, 20k sessiya (token olish uchun). `-v scale=0.1` — kichik to'plam (tezkor tekshiruv).

\set QUIET on
\if :{?scale}
\else
  \set scale 1
\endif

DO $$
BEGIN
  IF current_database() !~ '_load$' THEN
    RAISE EXCEPTION 'seed.sql: baza nomi "%" — faqat *_load bazalarida ishlaydi', current_database();
  END IF;
END $$;

SET client_min_messages = warning;
SET synchronous_commit = off;
SET work_mem = '256MB';
SET maintenance_work_mem = '1GB';

DROP SCHEMA IF EXISTS zl_seed CASCADE;
CREATE SCHEMA zl_seed;

CREATE TABLE zl_seed.cfg AS
SELECT (100000 * :scale)::int AS users,
       (20000 * :scale)::int AS artists,
       (50000 * :scale)::int AS albums,
       4 AS tracks_per_album,
       (5000000 * :scale)::bigint AS plays,
       20 AS likes_per_user,
       10 AS follows_per_user,
       (150000 * :scale)::int AS playlists,
       20 AS tracks_per_playlist,
       200 AS editorial,
       (20000 * :scale)::int AS sessions,
       60 AS play_days;

-- Deterministik UUID (v4 ko'rinishi): md5(prefiks || n).
CREATE FUNCTION zl_seed.uid(p text, n bigint) RETURNS uuid LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT (substr(h, 1, 12) || '4' || substr(h, 14, 3) || '8' || substr(h, 18, 15))::uuid
  FROM (SELECT md5(p || n::text) AS h) x
$$;
-- Deterministik "tasodif" [0,1).
CREATE FUNCTION zl_seed.h(k text) RETURNS double precision LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT (('x' || substr(md5(k), 1, 8))::bit(32)::bigint)::double precision / 4294967296.0
$$;
-- Albom → asosiy artist (darajali taqsimot: kichik raqamli artistlar ko'proq relizga ega).
CREATE FUNCTION zl_seed.album_artist(k bigint, artists int) RETURNS bigint LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT 1 + floor(artists * power(zl_seed.h('aa' || k), 1.6))::bigint
$$;
-- Lexorank kaliti (apps/api/src/playlists/lexorank.ts toKey bilan bir xil: base62, 6 belgi).
CREATE FUNCTION zl_seed.rank_key(n bigint) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE d text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'; s text := ''; i int;
BEGIN
  FOR i IN 1..6 LOOP s := substr(d, (n % 62)::int + 1, 1) || s; n := n / 62; END LOOP;
  RETURN s;
END $$;

CREATE TABLE zl_seed.first_names(i serial, v text);
INSERT INTO zl_seed.first_names(v) SELECT unnest(ARRAY[
  'Shahzoda','Yulduz','Ozoda','Sevara','Rayhon','Lola','Munisa','Shoxrux','Ulug''bek','Jasur','Sardor','Bahrom',
  'Dilnoza','Nodira','Kamola','Gulsanam','Ziyoda','Malika','Farrux','Botir','Otabek','Sherzod','Alisher','Javohir',
  'Madina','Nigora','Feruza','Zarina','Dildora','Umida','Bekzod','Doston','Akmal','Rustam','Timur','Anvar','Aziz',
  'Mohira','Sitora','Shahlo']);
CREATE TABLE zl_seed.last_names(i serial, v text);
INSERT INTO zl_seed.last_names(v) SELECT unnest(ARRAY[
  'Karimova','Usmonov','Rahimova','Tursunov','Yusupova','Nazarov','Qodirova','Ergashev','Sobirova','Aliyev',
  'Saidova','Xolmatov','Mirzayeva','Hamidov','Abdullayeva','Jo''rayev','Islomova','Rasulov','Ahmedova','Sultonov',
  'band','Group','Duo','Trio','Project','Beats','Sound','Crew','Navo','Sado']);
CREATE TABLE zl_seed.words(i serial, v text);
INSERT INTO zl_seed.words(v) SELECT unnest(ARRAY[
  'Sevgi','Yurak','Bahor','Toshkent','Samarqand','Oydin','Kecha','Tong','Yomg''ir','Daryo','Orzu','Sog''inch',
  'Baxt','Ko''zlar','Visol','Hijron','Navo','Qo''shiq','Bulbul','Shamol','Gul','Yo''l','Vatan','Do''st','Ona',
  'Kuz','Qish','Yoz','Osmon','Yulduzlar','Love','Night','Dance','Fire','Dream','Ritm','Sado','Lazgi','Andijon',
  'Farg''ona','Buxoro','Xorazm','Navro''z','Bayram','To''y','Jonim','Dilim','Armon','Umid','Hayot']);

\echo '>> lookup: janrlar, kayfiyatlar'
INSERT INTO genres (id, slug, name_i18n, color, sort_order, is_active, updated_at)
SELECT zl_seed.uid('g', i), 'zl-genre-' || i,
       jsonb_build_object('uz-Latn', 'Janr ' || i, 'uz-Cyrl', 'Жанр ' || i, 'ru', 'Жанр ' || i, 'en', 'Genre ' || i),
       '#facc15,#09090b', i, true, now()
FROM generate_series(1, 20) i
ON CONFLICT DO NOTHING;
INSERT INTO moods (id, slug, name_i18n, color, sort_order, is_active, updated_at)
SELECT zl_seed.uid('m', i), 'zl-mood-' || i,
       jsonb_build_object('uz-Latn', 'Kayfiyat ' || i, 'uz-Cyrl', 'Кайфият ' || i, 'ru', 'Настроение ' || i, 'en', 'Mood ' || i),
       '#facc15', i, true, now()
FROM generate_series(1, 12) i
ON CONFLICT DO NOTHING;

\echo '>> users'
INSERT INTO users (id, display_name, phone, phone_verified_at, locale, hide_explicit, status, premium_until,
                   country_code, last_active_at, created_at, updated_at)
SELECT zl_seed.uid('u', n),
       (SELECT v FROM zl_seed.first_names WHERE i = 1 + (n % 40)) || ' ' || n,
       '+99890' || lpad(n::text, 7, '0'),
       now() - interval '1 day' * (n % 700),
       (ARRAY['uz-Latn','uz-Latn','uz-Latn','uz-Cyrl','ru','en'])[1 + (n % 6)],
       zl_seed.h('hx' || n) < 0.05,
       'active',
       CASE WHEN zl_seed.h('pr' || n) < 0.15 THEN now() + interval '30 days' END,
       'UZ',
       now() - interval '1 hour' * (n % 500),
       now() - interval '1 day' * (n % 700),
       now()
FROM generate_series(1, (SELECT users FROM zl_seed.cfg)) n;

\echo '>> media: artist avatarlari, albom muqovalari'
INSERT INTO media_assets (id, kind, usage, status, bucket, storage_key, mime_type, width, height, owner_entity_type, owner_entity_id, created_at, updated_at)
SELECT zl_seed.uid('mav', a), 'image_original', 'avatar', 'ready', 'zornavo-media', 'zl/avatars/' || a || '.jpg', 'image/jpeg', 1000, 1000,
       'artist', zl_seed.uid('a', a), now(), now()
FROM generate_series(1, (SELECT artists FROM zl_seed.cfg)) a;
INSERT INTO media_assets (id, kind, usage, status, bucket, storage_key, mime_type, width, height, owner_entity_type, owner_entity_id, created_at, updated_at)
SELECT zl_seed.uid('mc', k), 'image_original', 'cover', 'ready', 'zornavo-media', 'zl/covers/' || k || '.jpg', 'image/jpeg', 3000, 3000,
       'album', zl_seed.uid('al', k), now(), now()
FROM generate_series(1, (SELECT albums FROM zl_seed.cfg)) k;

\echo '>> artists'
INSERT INTO artists (id, slug, name, bio, avatar_asset_id, country_code, status, verified_at, follower_count, monthly_listeners, created_at, updated_at)
SELECT zl_seed.uid('a', a),
       'zl-artist-' || a,
       (SELECT v FROM zl_seed.first_names WHERE i = 1 + (a % 40)) || ' ' || (SELECT v FROM zl_seed.last_names WHERE i = 1 + ((a / 40) % 30))
         || CASE WHEN a > 1200 THEN ' ' || a ELSE '' END,
       'Sintetik artist #' || a || '. O''zbek estradasi.',
       zl_seed.uid('mav', a), 'UZ', 'active',
       CASE WHEN a <= 2000 THEN now() - interval '100 days' END,
       0, 0, now() - interval '800 days', now()
FROM generate_series(1, (SELECT artists FROM zl_seed.cfg)) a;

\echo '>> albums (2 yil tarix, yangi relizlar ko''proq)'
INSERT INTO albums (id, slug, title, type, status, cover_asset_id, genre_id, language, explicit, release_date, published_at,
                    rights_holder_type, owner_artist_id, track_count, duration_sec, created_at, updated_at)
SELECT zl_seed.uid('al', k),
       'zl-album-' || k,
       (SELECT v FROM zl_seed.words WHERE i = 1 + (k % 50)) || ' ' || (SELECT v FROM zl_seed.words WHERE i = 1 + ((k / 50) % 50)) || ' ' || k,
       (ARRAY['single','ep','album','album','ep']::"ReleaseType"[])[1 + (k % 5)],
       CASE WHEN k % 97 = 0 THEN 'taken_down'::"ContentStatus" ELSE 'published'::"ContentStatus" END,
       zl_seed.uid('mc', k),
       zl_seed.uid('g', 1 + (k % 20)),
       'uz', false,
       (current_date - (730 * power(zl_seed.h('rd' || k), 2))::int),
       (current_date - (730 * power(zl_seed.h('rd' || k), 2))::int)::timestamptz,
       'artist', zl_seed.uid('a', zl_seed.album_artist(k, c.artists)),
       4, 0, now() - interval '800 days', now()
FROM generate_series(1, (SELECT albums FROM zl_seed.cfg)) k, zl_seed.cfg c;
INSERT INTO album_artists (album_id, artist_id, role, position)
SELECT zl_seed.uid('al', k), zl_seed.uid('a', zl_seed.album_artist(k, c.artists)), 'primary', 0
FROM generate_series(1, (SELECT albums FROM zl_seed.cfg)) k, zl_seed.cfg c;

\echo '>> audio media assets (original + 128/256 HLS variantlari)'
INSERT INTO media_assets (id, kind, usage, status, bucket, storage_key, mime_type, duration_ms, owner_entity_type, owner_entity_id, created_at, updated_at)
SELECT zl_seed.uid('ma', n), 'audio_original', 'track_audio', 'ready', 'zornavo-originals', 'zl/orig/' || n || '.flac', 'audio/flac',
       120000 + (zl_seed.h('d' || n) * 240000)::int, 'track', zl_seed.uid('t', n), now(), now()
FROM generate_series(1, (SELECT albums * tracks_per_album FROM zl_seed.cfg)) n;
INSERT INTO media_assets (id, parent_id, kind, usage, status, bucket, storage_key, mime_type, audio_quality, bitrate_kbps, codec, container, created_at, updated_at)
SELECT zl_seed.uid(p, n), zl_seed.uid('ma', n), 'audio_stream', 'track_audio', 'ready', 'zornavo-media',
       'zl/hls/' || n || '/' || br || '/index.m3u8', 'application/vnd.apple.mpegurl', q::"AudioQuality", br, 'aac', 'hls', now(), now()
FROM generate_series(1, (SELECT albums * tracks_per_album FROM zl_seed.cfg)) n,
     (VALUES ('mv1', 'normal', 128), ('mv2', 'high', 256)) v(p, q, br);

\echo '>> tracks'
INSERT INTO tracks (id, slug, title, duration_ms, explicit, language, genre_id, status, audio_asset_id, rights_holder_type, owner_artist_id,
                    published_at, play_count, like_count, created_at, updated_at)
SELECT zl_seed.uid('t', n),
       'zl-track-' || n,
       (SELECT v FROM zl_seed.words WHERE i = 1 + ((n * 7) % 50)) || ' ' || (SELECT v FROM zl_seed.words WHERE i = 1 + ((n / 13) % 50))
         || CASE WHEN n % 3 = 0 THEN ' ' || (SELECT v FROM zl_seed.words WHERE i = 1 + ((n / 3) % 50)) ELSE '' END,
       120000 + (zl_seed.h('d' || n) * 240000)::int,
       zl_seed.h('ex' || n) < 0.08,
       'uz',
       zl_seed.uid('g', 1 + (((n - 1) / 4 + 1) % 20)),
       CASE WHEN n % 211 = 0 THEN 'draft'::"ContentStatus" ELSE 'published'::"ContentStatus" END,
       zl_seed.uid('ma', n),
       'artist', zl_seed.uid('a', zl_seed.album_artist((n - 1) / 4 + 1, c.artists)),
       now() - interval '1 day' * (n % 700),
       0, 0, now() - interval '800 days', now()
FROM generate_series(1, (SELECT albums * tracks_per_album FROM zl_seed.cfg)) n, zl_seed.cfg c;
INSERT INTO release_tracks (album_id, track_id, disc_number, position)
SELECT zl_seed.uid('al', (n - 1) / 4 + 1), zl_seed.uid('t', n), 1, ((n - 1) % 4) + 1
FROM generate_series(1, (SELECT albums * tracks_per_album FROM zl_seed.cfg)) n;
INSERT INTO track_artists (track_id, artist_id, role, position)
SELECT zl_seed.uid('t', n), zl_seed.uid('a', zl_seed.album_artist((n - 1) / 4 + 1, c.artists)), 'primary', 0
FROM generate_series(1, (SELECT albums * tracks_per_album FROM zl_seed.cfg)) n, zl_seed.cfg c;
-- 15% treklarda featured artist
INSERT INTO track_artists (track_id, artist_id, role, position)
SELECT zl_seed.uid('t', n), zl_seed.uid('a', 1 + floor(c.artists * zl_seed.h('ft' || n))::bigint), 'featured', 1
FROM generate_series(1, (SELECT albums * tracks_per_album FROM zl_seed.cfg)) n, zl_seed.cfg c
WHERE zl_seed.h('hf' || n) < 0.15
ON CONFLICT DO NOTHING;
INSERT INTO track_moods (track_id, mood_id)
SELECT zl_seed.uid('t', n), zl_seed.uid('m', 1 + (n % 12))
FROM generate_series(1, (SELECT albums * tracks_per_album FROM zl_seed.cfg)) n
ON CONFLICT DO NOTHING;

\echo '>> play_events partitsiyalari'
SELECT zv_ensure_monthly_partitions('play_events', 3, 2);

\echo '>> play_events (5M, kuchli darajali taqsimot: mashhur treklar ko''p tinglanadi)'
-- Trek indeksi: 1 + floor(T * r^3) — eng mashhur 1% treklar tinglashlarning ~20% ini oladi.
-- Bo'laklab (500k) yoziladi — xotira va WAL uchun.
DO $$
DECLARE c record; s bigint := 0; chunk bigint := 500000;
BEGIN
  SELECT * INTO c FROM zl_seed.cfg;
  WHILE s < c.plays LOOP
    INSERT INTO play_events (id, occurred_at, client_event_id, received_at, user_id, track_id, album_id, artist_id, rights_holder_type,
                             rights_holder_id, platform, source, duration_listened_ms, track_duration_ms, counted, skipped, quality,
                             is_premium, country_code)
    SELECT gen_random_uuid(), x.at, gen_random_uuid(), x.at,
           zl_seed.uid('u', x.u), zl_seed.uid('t', x.t), zl_seed.uid('al', (x.t - 1) / 4 + 1), zl_seed.uid('a', zl_seed.album_artist((x.t - 1) / 4 + 1, c.artists)),
           'artist', zl_seed.uid('a', zl_seed.album_artist((x.t - 1) / 4 + 1, c.artists)),
           (ARRAY['android','android','ios','web']::"DevicePlatform"[])[1 + (x.i % 4)],
           (ARRAY['search','recommendation','playlist','album','artist','chart','library','other']::"PlaySource"[])[1 + (x.i % 8)],
           CASE WHEN x.i % 5 = 0 THEN 12000 ELSE 150000 END, 200000,
           x.i % 5 <> 0, x.i % 5 = 0, 'normal', x.i % 7 = 0, 'UZ'
    FROM (
      SELECT i,
             1 + floor(c.users * power(zl_seed.h('pu' || i), 1.5))::bigint AS u,
             1 + floor(c.albums * c.tracks_per_album * power(zl_seed.h('pt' || i), 3))::bigint AS t,
             date_trunc('second', now() - interval '1 second' * floor(c.play_days * 86400 * zl_seed.h('pa' || i))) AS at
      FROM generate_series(s + 1, LEAST(s + chunk, c.plays)) i
    ) x;
    s := s + chunk;
    RAISE NOTICE 'play_events: %', s;
  END LOOP;
END $$;

\echo '>> daily_track_stats / daily_artist_stats (chartlar va mashhurlik uchun)'
INSERT INTO daily_track_stats (date, track_id, plays, streams_total, unique_listeners, listen_ms, skips, premium_plays, by_country, updated_at)
SELECT (occurred_at AT TIME ZONE 'Asia/Tashkent')::date, track_id,
       count(*) FILTER (WHERE counted), count(*), count(DISTINCT user_id), sum(duration_listened_ms), count(*) FILTER (WHERE skipped),
       count(*) FILTER (WHERE counted AND is_premium), jsonb_build_object('UZ', count(*) FILTER (WHERE counted)), now()
FROM play_events GROUP BY 1, 2;
INSERT INTO daily_artist_stats (date, artist_id, plays, unique_listeners, listen_ms, by_country, updated_at)
SELECT (occurred_at AT TIME ZONE 'Asia/Tashkent')::date, artist_id,
       count(*) FILTER (WHERE counted), count(DISTINCT user_id), sum(duration_listened_ms), jsonb_build_object('UZ', count(*) FILTER (WHERE counted)), now()
FROM play_events GROUP BY 1, 2;
-- Umumiy hisoblagich: 60 kunlik tinglashlar + "tarixiy" qism (2 yil) — tartib saqlanadi.
UPDATE tracks t SET play_count = s.plays * 12 FROM (SELECT track_id, sum(plays) AS plays FROM daily_track_stats GROUP BY 1) s WHERE s.track_id = t.id;
UPDATE artists a SET play_count = s.plays * 12, monthly_listeners = s.listeners
FROM (SELECT artist_id, sum(plays) AS plays, sum(unique_listeners) AS listeners FROM daily_artist_stats WHERE date > current_date - 30 GROUP BY 1) s
WHERE s.artist_id = a.id;

\echo '>> likes, follows'
INSERT INTO track_likes (user_id, track_id, created_at)
SELECT zl_seed.uid('u', u), zl_seed.uid('t', 1 + floor(c.albums * c.tracks_per_album * power(zl_seed.h('lk' || u || ':' || j), 2.5))::bigint),
       now() - interval '1 hour' * ((u * j) % 5000)
FROM zl_seed.cfg c, generate_series(1, c.users) u, generate_series(1, c.likes_per_user) j
ON CONFLICT DO NOTHING;
INSERT INTO artist_follows (user_id, artist_id, notify, created_at)
SELECT zl_seed.uid('u', u), zl_seed.uid('a', 1 + floor(c.artists * power(zl_seed.h('fw' || u || ':' || j), 2.5))::bigint), true,
       now() - interval '1 hour' * ((u * j) % 5000)
FROM zl_seed.cfg c, generate_series(1, c.users) u, generate_series(1, c.follows_per_user) j
ON CONFLICT DO NOTHING;
UPDATE tracks t SET like_count = s.n FROM (SELECT track_id, count(*) AS n FROM track_likes GROUP BY 1) s WHERE s.track_id = t.id;
UPDATE artists a SET follower_count = s.n FROM (SELECT artist_id, count(*) AS n FROM artist_follows GROUP BY 1) s WHERE s.artist_id = a.id;

\echo '>> playlists (foydalanuvchi + tahririy)'
-- Pleylist m egasi: ((m-1) % users) + 1 — har bir foydalanuvchida kamida bitta (uid('pl', n) — n-foydalanuvchiniki).
INSERT INTO playlists (id, owner_user_id, kind, title, visibility, share_token, track_count, duration_sec, created_at, updated_at)
SELECT zl_seed.uid('pl', m), zl_seed.uid('u', ((m - 1) % c.users) + 1), 'user',
       'Mening pleylistim ' || m,
       CASE WHEN zl_seed.h('pv' || m) < 0.7 THEN 'public'::"PlaylistVisibility" ELSE 'private'::"PlaylistVisibility" END,
       substr(md5('st' || m), 1, 24), c.tracks_per_playlist, c.tracks_per_playlist * 240, now() - interval '1 hour' * (m % 9000), now()
FROM zl_seed.cfg c, generate_series(1, c.playlists) m;
INSERT INTO playlists (id, owner_user_id, kind, title, title_i18n, description, visibility, share_token, editorial_status, genre_id, mood_id,
                       is_featured, sort_order, track_count, duration_sec, cover_color, created_at, updated_at)
SELECT zl_seed.uid('ed', e), NULL, 'editorial',
       'Zornavo tanlovi ' || e,
       jsonb_build_object('uz-Latn', 'Zornavo tanlovi ' || e, 'uz-Cyrl', 'Зорнаво танлови ' || e, 'ru', 'Выбор Zornavo ' || e, 'en', 'Zornavo picks ' || e),
       'Tahririy to''plam', 'public', substr(md5('ste' || e), 1, 24), 'published',
       zl_seed.uid('g', 1 + (e % 20)), zl_seed.uid('m', 1 + (e % 12)), e <= 20, e, 50, 50 * 240, '#facc15,#09090b', now(), now()
FROM generate_series(1, (SELECT editorial FROM zl_seed.cfg)) e;
INSERT INTO playlist_tracks (id, playlist_id, track_id, rank, added_by_user_id, added_at)
SELECT zl_seed.uid('pt', m * 100 + j), zl_seed.uid('pl', m),
       zl_seed.uid('t', 1 + floor(c.albums * c.tracks_per_album * power(zl_seed.h('pp' || m || ':' || j), 2))::bigint),
       zl_seed.rank_key(j::bigint * 1048576), zl_seed.uid('u', ((m - 1) % c.users) + 1), now()
FROM zl_seed.cfg c, generate_series(1, c.playlists) m, generate_series(1, c.tracks_per_playlist) j;
INSERT INTO playlist_tracks (id, playlist_id, track_id, rank, added_at)
SELECT zl_seed.uid('pte', e * 100 + j), zl_seed.uid('ed', e),
       zl_seed.uid('t', 1 + floor(c.albums * c.tracks_per_album * power(zl_seed.h('pe' || e || ':' || j), 3))::bigint),
       zl_seed.rank_key(j::bigint * 1048576), now()
FROM zl_seed.cfg c, generate_series(1, c.editorial) e, generate_series(1, 50) j;

\echo '>> sessions (token beriladigan foydalanuvchilar: 1..sessions)'
INSERT INTO sessions (id, user_id, refresh_token_hash, transport, platform, last_used_at, expires_at, created_at, updated_at)
SELECT zl_seed.uid('s', n), zl_seed.uid('u', n), encode(sha256(('zl-load-refresh-' || n)::bytea), 'hex'), 'bearer', 'android',
       now(), now() + interval '30 days', now(), now()
FROM generate_series(1, (SELECT sessions FROM zl_seed.cfg)) n;
INSERT INTO user_roles (id, user_id, role)
SELECT zl_seed.uid('ur', n), zl_seed.uid('u', n), 'listener'
FROM generate_series(1, (SELECT users FROM zl_seed.cfg)) n
ON CONFLICT DO NOTHING;

\echo '>> ANALYZE'
DROP SCHEMA zl_seed CASCADE;
\set QUIET off
VACUUM (ANALYZE);
