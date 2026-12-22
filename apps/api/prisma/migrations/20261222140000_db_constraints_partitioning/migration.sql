-- =====================================================================
-- Zornavo: Prisma ifoda eta olmaydigan qismlar (qo'lda yozilgan SQL).
--  1) play_events, ad_impressions, ad_clicks — oylik partitioning (UTC chegaralar, default bo'lim YO'Q)
--  2) CHECK cheklovlar
--  3) NULLS NOT DISTINCT unikal indekslar
--  4) Partial / ifodali unikal indekslar (lower(slug), ISRC, faol obuna, default'lar, ledger ...)
--  5) btree_gist EXCLUDE: bir trek + egada vaqt oynalari kesishmasin
--  6) Triggerlar: append-only jadvallar, imzo, split'lar, shartnoma matni o'zgarmasligi
--  7) playlist_tracks.rank uchun "C" collation, o'qilmagan bildirishnomalar partial indeksi
-- Eslatma: Prisma bilgan indeks/PK nomlari o'zgarmaydi (drift bo'lmasligi uchun). Bu yerda
-- qo'shilgan ifodali/partial indekslarni Prisma sxemada ko'rmaydi — ularga mos oddiy @@index bor.
-- =====================================================================

-- ---------- 1. Oylik partitioning (UTC) ----------

-- Berilgan oy uchun bo'lim: <parent>_YYYY_MM, chegaralar UTC yarim tunda.
CREATE OR REPLACE FUNCTION zv_create_monthly_partition(parent text, month_start date)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  m date := date_trunc('month', month_start)::date;
  part text := parent || '_' || to_char(m, 'YYYY_MM');
BEGIN
  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS %I PARTITION OF %I FOR VALUES FROM (%L) TO (%L)',
    part, parent,
    to_char(m, 'YYYY-MM-DD') || ' 00:00:00+00',
    to_char((m + interval '1 month')::date, 'YYYY-MM-DD') || ' 00:00:00+00'
  );
END $$;

-- Joriy UTC oyidan oldingi/keyingi N oy uchun bo'limlar.
-- Migrator (scripts/migrate.sh → prisma/sql/ensure-partitions.sql) va oylik worker chaqiradi: (1, 12).
-- Default bo'lim yo'q: oraliqdan tashqari occurred_at INSERT xatosi beradi; ilova oldindan rad etadi
-- (play_events: [now − 14 kun, now + 5 daqiqa]).
CREATE OR REPLACE FUNCTION zv_ensure_monthly_partitions(parent text, months_back int, months_ahead int)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  i int;
  base date := date_trunc('month', now() AT TIME ZONE 'UTC')::date;
BEGIN
  FOR i IN -months_back..months_ahead LOOP
    PERFORM zv_create_monthly_partition(parent, (base + make_interval(months => i))::date);
  END LOOP;
END $$;

-- play_events
CREATE TABLE "play_events_p" (LIKE "play_events" INCLUDING DEFAULTS INCLUDING CONSTRAINTS) PARTITION BY RANGE ("occurred_at");
DROP TABLE "play_events";
ALTER TABLE "play_events_p" RENAME TO "play_events";
ALTER TABLE "play_events" ADD CONSTRAINT "play_events_pkey" PRIMARY KEY ("id", "occurred_at");
CREATE UNIQUE INDEX "play_events_client_event_id_occurred_at_key" ON "play_events"("client_event_id", "occurred_at");
CREATE INDEX "play_events_user_id_occurred_at_idx" ON "play_events"("user_id", "occurred_at");
CREATE INDEX "play_events_track_id_occurred_at_idx" ON "play_events"("track_id", "occurred_at");
CREATE INDEX "play_events_occurred_at_idx" ON "play_events" USING BRIN ("occurred_at");
ALTER TABLE "play_events" ADD CONSTRAINT "play_events_durations_check"
  CHECK ("duration_listened_ms" >= 0 AND "track_duration_ms" >= 0);
SELECT zv_ensure_monthly_partitions('play_events', 1, 12);

-- ad_impressions
CREATE TABLE "ad_impressions_p" (LIKE "ad_impressions" INCLUDING DEFAULTS INCLUDING CONSTRAINTS) PARTITION BY RANGE ("occurred_at");
DROP TABLE "ad_impressions";
ALTER TABLE "ad_impressions_p" RENAME TO "ad_impressions";
ALTER TABLE "ad_impressions" ADD CONSTRAINT "ad_impressions_pkey" PRIMARY KEY ("id", "occurred_at");
CREATE INDEX "ad_impressions_campaign_id_occurred_at_idx" ON "ad_impressions"("campaign_id", "occurred_at");
CREATE INDEX "ad_impressions_creative_id_occurred_at_idx" ON "ad_impressions"("creative_id", "occurred_at");
CREATE INDEX "ad_impressions_user_id_occurred_at_idx" ON "ad_impressions"("user_id", "occurred_at");
SELECT zv_ensure_monthly_partitions('ad_impressions', 1, 12);

-- ad_clicks
CREATE TABLE "ad_clicks_p" (LIKE "ad_clicks" INCLUDING DEFAULTS INCLUDING CONSTRAINTS) PARTITION BY RANGE ("occurred_at");
DROP TABLE "ad_clicks";
ALTER TABLE "ad_clicks_p" RENAME TO "ad_clicks";
ALTER TABLE "ad_clicks" ADD CONSTRAINT "ad_clicks_pkey" PRIMARY KEY ("id", "occurred_at");
CREATE INDEX "ad_clicks_campaign_id_occurred_at_idx" ON "ad_clicks"("campaign_id", "occurred_at");
SELECT zv_ensure_monthly_partitions('ad_clicks', 1, 12);

-- ---------- 2. CHECK cheklovlar ----------

-- Katalog: huquq egasi turi va FK mosligi (artist XOR leybl).
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_rights_holder_check" CHECK (
  ("rights_holder_type" = 'artist' AND "owner_artist_id" IS NOT NULL AND "owner_label_id" IS NULL) OR
  ("rights_holder_type" = 'label' AND "owner_label_id" IS NOT NULL AND "owner_artist_id" IS NULL));
ALTER TABLE "albums" ADD CONSTRAINT "albums_rights_holder_check" CHECK (
  ("rights_holder_type" = 'artist' AND "owner_artist_id" IS NOT NULL AND "owner_label_id" IS NULL) OR
  ("rights_holder_type" = 'label' AND "owner_label_id" IS NOT NULL AND "owner_artist_id" IS NULL));
ALTER TABLE "videos" ADD CONSTRAINT "videos_rights_holder_check" CHECK (
  ("rights_holder_type" = 'artist' AND "owner_artist_id" IS NOT NULL AND "owner_label_id" IS NULL) OR
  ("rights_holder_type" = 'label' AND "owner_label_id" IS NOT NULL AND "owner_artist_id" IS NULL));

-- Royalti/to'lov jadvallari: holder_type + artist_id/label_id.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['track_rights_splits','royalty_statements','ledger_entries','payout_accounts','payout_requests','payouts'] LOOP
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I CHECK ((holder_type = ''artist'' AND artist_id IS NOT NULL AND label_id IS NULL) OR (holder_type = ''label'' AND label_id IS NOT NULL AND artist_id IS NULL))',
      t, t || '_holder_check');
  END LOOP;
END $$;

-- Treklar: ISRC formati, e'lon qilingan trekda davomiylik > 0.
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_isrc_format_check" CHECK ("isrc" IS NULL OR "isrc" ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$');
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_published_duration_check" CHECK ("status" <> 'published' OR "duration_ms" > 0);
ALTER TABLE "release_tracks" ADD CONSTRAINT "release_tracks_position_check" CHECK ("disc_number" >= 1 AND "position" >= 1);
ALTER TABLE "release_availability" ADD CONSTRAINT "release_availability_target_check" CHECK (num_nonnulls("album_id", "track_id") = 1);
ALTER TABLE "release_availability" ADD CONSTRAINT "release_availability_territories_check" CHECK (
  cardinality("territories") > 0 AND ("ends_at" IS NULL OR "starts_at" IS NULL OR "ends_at" > "starts_at"));

-- Slug'lar kichik harfda (oddiy tenglik @@index([slug]) dan foydalanadi; lower(slug) unikal indeksi bilan mos).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['artists','labels','albums','tracks','videos'] LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (slug = lower(slug))', t, t || '_slug_lower_check');
  END LOOP;
END $$;

-- Pleylist: foydalanuvchi pleylistining egasi bor.
ALTER TABLE "playlists" ADD CONSTRAINT "playlists_user_owner_check" CHECK ("kind" <> 'user' OR "owner_user_id" IS NOT NULL);

-- To'rt ko'z: tasdiqlovchi so'rovchi bo'lmasin.
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_four_eyes_check" CHECK ("approved_by_id" IS NULL OR "approved_by_id" <> "requested_by_id");
ALTER TABLE "payout_requests" ADD CONSTRAINT "payout_requests_four_eyes_check" CHECK ("reviewed_by_id" IS NULL OR "reviewed_by_id" <> "requested_by_user_id");

-- Royalti: ulushlar, oynalar, valyuta (hovuz faqat UZS).
ALTER TABLE "track_rights_splits" ADD CONSTRAINT "track_rights_splits_share_check" CHECK ("share_bps" BETWEEN 1 AND 10000);
ALTER TABLE "track_rights_splits" ADD CONSTRAINT "track_rights_splits_window_check" CHECK ("valid_to" IS NULL OR "valid_to" > "valid_from");
ALTER TABLE "royalty_holds" ADD CONSTRAINT "royalty_holds_window_check" CHECK ("valid_to" IS NULL OR "valid_to" > "valid_from");
ALTER TABLE "royalty_holds" ADD CONSTRAINT "royalty_holds_resolution_check" CHECK ("resolution" IS NULL OR "resolution" IN ('released', 'forfeited'));
ALTER TABLE "royalty_statement_lines" ADD CONSTRAINT "royalty_statement_lines_share_check" CHECK ("share_bps" BETWEEN 1 AND 10000);
ALTER TABLE "royalty_periods" ADD CONSTRAINT "royalty_periods_range_check" CHECK ("period_end" > "period_start" AND "currency" = 'UZS');
ALTER TABLE "royalty_calculation_runs" ADD CONSTRAINT "royalty_calculation_runs_amounts_check" CHECK (
  "pool_minor" >= 0 AND "platform_share_minor" >= 0 AND "total_counted_plays" >= 0 AND "total_held_plays" >= 0);
ALTER TABLE "royalty_revenue_inputs" ADD CONSTRAINT "royalty_revenue_inputs_fx_check" CHECK ("fx_rate" > 0);
ALTER TABLE "revenue_recognitions" ADD CONSTRAINT "revenue_recognitions_fx_check" CHECK ("fx_rate" > 0 AND "currency" = 'UZS');
ALTER TABLE "royalty_statements" ADD CONSTRAINT "royalty_statements_amount_check" CHECK ("amount_minor" >= 0 AND "held_amount_minor" >= 0);
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_currency_check" CHECK ("currency" = 'UZS');

ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_percent_check" CHECK ("percent_off_bps" IS NULL OR "percent_off_bps" BETWEEN 1 AND 10000);
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_number_check" CHECK ("redemption_number" >= 1);
ALTER TABLE "feature_flags" ADD CONSTRAINT "feature_flags_rollout_check" CHECK ("rollout_percent" BETWEEN 0 AND 100);

-- Pul: manfiy bo'lmasin (ledger_entries bundan mustasno — u ishorali).
ALTER TABLE "plan_prices" ADD CONSTRAINT "plan_prices_amount_check" CHECK ("amount_minor" >= 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_check" CHECK ("amount_minor" >= 0 AND "fee_minor" >= 0 AND "tax_minor" >= 0 AND "refunded_minor" >= 0 AND "refunded_minor" <= "amount_minor");
ALTER TABLE "payment_provider_transactions" ADD CONSTRAINT "payment_provider_transactions_amount_check" CHECK ("amount_minor" >= 0);
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount_check" CHECK ("amount_minor" > 0);
ALTER TABLE "payout_requests" ADD CONSTRAINT "payout_requests_amount_check" CHECK ("amount_minor" > 0);
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_amount_check" CHECK ("amount_minor" > 0 AND "net_amount_minor" >= 0);

-- Izoh faqat bitta obyektga tegishli (trek yoki video).
ALTER TABLE "comments" ADD CONSTRAINT "comments_target_check" CHECK (num_nonnulls("track_id", "video_id") = 1);

-- Foydalanuvchi: til va email normalizatsiyasi.
ALTER TABLE "users" ADD CONSTRAINT "users_locale_check" CHECK ("locale" IN ('uz-Latn', 'uz-Cyrl', 'ru', 'en'));
ALTER TABLE "users" ADD CONSTRAINT "users_email_lower_check" CHECK ("email" IS NULL OR "email" = lower("email"));
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_code_upper_check" CHECK ("code" = upper("code"));

-- ---------- 3. NULLS NOT DISTINCT ----------
DROP INDEX "royalty_statements_run_id_holder_type_artist_id_label_id_key";
CREATE UNIQUE INDEX "royalty_statements_run_id_holder_type_artist_id_label_id_key"
  ON "royalty_statements"("run_id", "holder_type", "artist_id", "label_id") NULLS NOT DISTINCT;

DROP INDEX "royalty_statement_lines_statement_id_track_id_split_id_key";
CREATE UNIQUE INDEX "royalty_statement_lines_statement_id_track_id_split_id_key"
  ON "royalty_statement_lines"("statement_id", "track_id", "split_id") NULLS NOT DISTINCT;

DROP INDEX "charts_period_genre_id_country_code_period_start_key";
CREATE UNIQUE INDEX "charts_period_genre_id_country_code_period_start_key"
  ON "charts"("period", "genre_id", "country_code", "period_start") NULLS NOT DISTINCT;

-- ---------- 4. Partial / ifodali unikal indekslar ----------

-- Foydalanuvchi identifikatorlari (o'chirilgan/anonimlashtirilganlar band qilmaydi).
CREATE UNIQUE INDEX "users_phone_live_uniq" ON "users"(lower("phone")) WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "users_email_live_uniq" ON "users"(lower("email")) WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "users_username_live_uniq" ON "users"(lower("username")) WHERE "deleted_at" IS NULL;

-- Slug'lar (registrga sezgir emas), UPC, matn tili.
CREATE UNIQUE INDEX "artists_slug_live_uniq" ON "artists"(lower("slug")) WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "labels_slug_live_uniq" ON "labels"(lower("slug")) WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "albums_slug_live_uniq" ON "albums"(lower("slug")) WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "tracks_slug_live_uniq" ON "tracks"(lower("slug")) WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "videos_slug_live_uniq" ON "videos"(lower("slug")) WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "albums_upc_live_uniq" ON "albums"(lower("upc")) WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "lyrics_track_language_live_uniq" ON "lyrics"("track_id", lower("language")) WHERE "deleted_at" IS NULL;

-- ISRC: faqat jonli (rejalashtirilgan/e'lon qilingan) yozuvlar orasida unikal. Yangi relizda
-- to'qnashuv bo'lsa ReleaseService moderatsiya elementiga autoChecks.isrcConflict yozadi.
CREATE UNIQUE INDEX "tracks_isrc_live_uniq" ON "tracks"("isrc")
  WHERE "deleted_at" IS NULL AND "isrc" IS NOT NULL AND "status" IN ('scheduled', 'published');

-- Bitta ob'ekt uchun bitta ochiq moderatsiya elementi.
CREATE UNIQUE INDEX "moderation_items_one_open_per_target" ON "moderation_items"("target_type", "target_id")
  WHERE "status" IN ('pending', 'in_review', 'escalated', 'changes_requested');

-- Har ob'ektda bitta ochiq tahrir (draft/pending_review/approved — hali qo'llanmagan).
CREATE UNIQUE INDEX "track_revisions_one_open_per_track" ON "track_revisions"("entity_id")
  WHERE "status" IN ('draft', 'pending_review', 'approved');
CREATE UNIQUE INDEX "album_revisions_one_open_per_album" ON "album_revisions"("entity_id")
  WHERE "status" IN ('draft', 'pending_review', 'approved');

-- Artist bir nechta leyblda faol bo'lishi mumkin; bitta (leybl, artist) juftligida bitta faol bog'lanish.
CREATE UNIQUE INDEX "label_artists_one_active_per_pair" ON "label_artists"("label_id", "artist_id") WHERE "status" = 'active';

-- Bitta faol Premium: o'z obunasi yoki oila/duo a'zoligi (egasi ham a'zo sifatida yoziladi).
CREATE UNIQUE INDEX "subscriptions_one_live_per_user" ON "subscriptions"("user_id")
  WHERE "status" IN ('trialing', 'active', 'past_due');
CREATE UNIQUE INDEX "subscription_members_one_active_per_user" ON "subscription_members"("user_id")
  WHERE "status" = 'active';

-- Bir obuna davri uchun bitta (kutilayotgan/muvaffaqiyatli) to'lov — ikki marta yechilmaydi.
CREATE UNIQUE INDEX "payments_subscription_period_uniq" ON "payments"("subscription_id", "billing_period_start")
  WHERE "subscription_id" IS NOT NULL AND "billing_period_start" IS NOT NULL
    AND "status" IN ('pending', 'processing', 'succeeded');

-- Default'lar.
CREATE UNIQUE INDEX "payment_methods_one_default_per_user" ON "payment_methods"("user_id")
  WHERE "is_default" AND "status" = 'active';
CREATE UNIQUE INDEX "payout_accounts_one_default_per_holder" ON "payout_accounts"("holder_type", (coalesce("artist_id", "label_id")))
  WHERE "is_default" AND "deleted_at" IS NULL;

-- Ledger: hisobot bir marta o'tkaziladi; to'lov/so'rov bo'yicha har tur bir marta.
CREATE UNIQUE INDEX "ledger_entries_statement_royalty_uniq" ON "ledger_entries"("statement_id")
  WHERE "type" = 'royalty';
CREATE UNIQUE INDEX "ledger_entries_statement_hold_uniq" ON "ledger_entries"("statement_id", "royalty_hold_id")
  WHERE "type" = 'royalty_hold';
CREATE UNIQUE INDEX "ledger_entries_payout_type_uniq" ON "ledger_entries"("payout_id", "type")
  WHERE "payout_id" IS NOT NULL;
CREATE UNIQUE INDEX "ledger_entries_payout_request_type_uniq" ON "ledger_entries"("payout_request_id", "type")
  WHERE "payout_request_id" IS NOT NULL;

-- O'qilmagan bildirishnomalar (badge soni, ro'yxat).
CREATE INDEX "notifications_user_unread_idx" ON "notifications"("user_id", "created_at" DESC) WHERE "read_at" IS NULL;

-- ---------- 5. Split oynalari kesishmasin ----------
-- Egasi: coalesce(artist_id, label_id) — UUID'lar jadvallararo unikal; holder_type CHECK bilan mos.
ALTER TABLE "track_rights_splits" ADD CONSTRAINT "track_rights_splits_no_overlap"
  EXCLUDE USING gist (
    "track_id" WITH =,
    (coalesce("artist_id", "label_id")) WITH =,
    tstzrange("valid_from", "valid_to", '[)') WITH &&
  );

-- ---------- 6. Triggerlar ----------
CREATE OR REPLACE FUNCTION zv_forbid_modification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Jadval % faqat qo''shish uchun: % taqiqlangan', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE TRIGGER "audit_logs_append_only" BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION zv_forbid_modification();
CREATE TRIGGER "ledger_entries_append_only" BEFORE UPDATE OR DELETE ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION zv_forbid_modification();
CREATE TRIGGER "moderation_decisions_append_only" BEFORE UPDATE OR DELETE ON "moderation_decisions"
  FOR EACH ROW EXECUTE FUNCTION zv_forbid_modification();
CREATE TRIGGER "entity_changes_append_only" BEFORE DELETE ON "entity_changes"
  FOR EACH ROW EXECUTE FUNCTION zv_forbid_modification();
CREATE TRIGGER "royalty_track_totals_append_only" BEFORE UPDATE OR DELETE ON "royalty_track_totals"
  FOR EACH ROW EXECUTE FUNCTION zv_forbid_modification();

-- Split'lar: faqat qo'shish; yagona ruxsat etilgan o'zgarish — ochiq oynani yopish (valid_to NULL → qiymat).
CREATE OR REPLACE FUNCTION zv_split_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'track_rights_splits: o''chirish taqiqlangan (valid_to bilan yoping)' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.valid_to IS NOT NULL OR NEW.valid_to IS NULL
     OR (to_jsonb(NEW) - 'valid_to') <> (to_jsonb(OLD) - 'valid_to') THEN
    RAISE EXCEPTION 'track_rights_splits: faqat valid_to''ni bir marta o''rnatish mumkin; yangi ulush — yangi qator'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "track_rights_splits_append_only" BEFORE UPDATE OR DELETE ON "track_rights_splits"
  FOR EACH ROW EXECUTE FUNCTION zv_split_append_only();

-- Imzo: o'chirib bo'lmaydi; faqat bekor qilish / almashtirish / PDF maydonlari o'zgarishi mumkin.
CREATE OR REPLACE FUNCTION zv_contract_signature_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  mutable text[] := ARRAY['superseded_at','revoked_at','revoke_reason','pdf_asset_id','pdf_storage_key','pdf_sha256'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'contract_signatures: o''chirish taqiqlangan' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'contract_signatures: imzo ma''lumotlarini o''zgartirish taqiqlangan' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "contract_signatures_guard" BEFORE UPDATE OR DELETE ON "contract_signatures"
  FOR EACH ROW EXECUTE FUNCTION zv_contract_signature_guard();

-- Shartnoma versiyasi: draft'dan chiqqach matn va mazmun ustunlari o'zgarmaydi, o'chirilmaydi,
-- draft'ga qaytmaydi. Ruxsat: status (published → retired), published_at, updated_at.
CREATE OR REPLACE FUNCTION zv_contract_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  mutable text[] := ARRAY['status','published_at','updated_at'];
BEGIN
  IF OLD.status = 'draft' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'contract_versions: e''lon qilingan versiyani o''chirish taqiqlangan' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.status = 'draft' OR (to_jsonb(NEW) - mutable) <> (to_jsonb(OLD) - mutable) THEN
    RAISE EXCEPTION 'contract_versions: e''lon qilingan versiya o''zgarmaydi (yangi versiya yarating)' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "contract_versions_guard" BEFORE UPDATE OR DELETE ON "contract_versions"
  FOR EACH ROW EXECUTE FUNCTION zv_contract_version_guard();

CREATE OR REPLACE FUNCTION zv_contract_text_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_status text;
  v_id uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.version_id ELSE NEW.version_id END;
BEGIN
  SELECT status::text INTO v_status FROM contract_versions WHERE id = v_id;
  IF TG_OP = 'UPDATE' AND OLD.version_id <> NEW.version_id THEN
    RAISE EXCEPTION 'contract_version_texts: version_id o''zgarmaydi' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- v_status NULL — versiya o'chirilmoqda (faqat draft o'chirilishi mumkin, yuqoridagi trigger tekshiradi).
  IF v_status IS NOT NULL AND v_status <> 'draft' THEN
    RAISE EXCEPTION 'contract_version_texts: e''lon qilingan versiya matni o''zgarmaydi' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER "contract_version_texts_guard" BEFORE INSERT OR UPDATE OR DELETE ON "contract_version_texts"
  FOR EACH ROW EXECUTE FUNCTION zv_contract_text_guard();

-- ---------- 7. Collation ----------
ALTER TABLE "playlist_tracks" ALTER COLUMN "rank" TYPE VARCHAR(64) COLLATE "C";
