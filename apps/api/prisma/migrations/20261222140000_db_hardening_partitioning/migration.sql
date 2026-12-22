-- =====================================================================
-- Zornavo: Prisma ifoda eta olmaydigan qismlar (qo'lda yozilgan SQL).
--  1) play_events, ad_impressions, ad_clicks — oylar bo'yicha partitioning
--  2) CHECK cheklovlar (huquq egasi, pul, foizlar)
--  3) NULLS NOT DISTINCT unikal indekslar
--  4) Faqat qo'shiladigan (append-only) jadvallar uchun triggerlar
--  5) playlist_tracks.rank uchun "C" collation (fractional indexing)
-- Eslatma: indeks/PK nomlari Prisma generatsiya qilgan nomlar bilan bir xil saqlanadi,
-- shunda `prisma migrate diff` drift ko'rsatmaydi.
-- =====================================================================

-- ---------- 1. Oylik partitioning ----------

-- Berilgan oy uchun bo'lim yaratadi: <parent>_YYYY_MM.
CREATE OR REPLACE FUNCTION zv_create_monthly_partition(parent text, month_start date)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  m date := date_trunc('month', month_start)::date;
  part text := parent || '_' || to_char(m, 'YYYY_MM');
BEGIN
  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS %I PARTITION OF %I FOR VALUES FROM (%L) TO (%L)',
    part, parent, m::timestamptz, (m + interval '1 month')::timestamptz
  );
END $$;

-- Joriy oydan oldingi/keyingi N oy uchun bo'limlarni ta'minlaydi.
-- Worker har oy chaqiradi: SELECT zv_ensure_monthly_partitions('play_events', 1, 3);
CREATE OR REPLACE FUNCTION zv_ensure_monthly_partitions(parent text, months_back int, months_ahead int)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  i int;
BEGIN
  FOR i IN -months_back..months_ahead LOOP
    PERFORM zv_create_monthly_partition(parent, (date_trunc('month', now()) + make_interval(months => i))::date);
  END LOOP;
END $$;

-- play_events
CREATE TABLE "play_events_p" (LIKE "play_events" INCLUDING DEFAULTS INCLUDING CONSTRAINTS) PARTITION BY RANGE ("occurred_at");
DROP TABLE "play_events";
ALTER TABLE "play_events_p" RENAME TO "play_events";
ALTER TABLE "play_events" ADD CONSTRAINT "play_events_pkey" PRIMARY KEY ("id", "occurred_at");
CREATE INDEX "play_events_track_id_occurred_at_idx" ON "play_events"("track_id", "occurred_at");
CREATE INDEX "play_events_user_id_occurred_at_idx" ON "play_events"("user_id", "occurred_at");
CREATE INDEX "play_events_artist_id_occurred_at_idx" ON "play_events"("artist_id", "occurred_at");
CREATE INDEX "play_events_rights_holder_id_occurred_at_idx" ON "play_events"("rights_holder_id", "occurred_at");
CREATE TABLE "play_events_default" PARTITION OF "play_events" DEFAULT;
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
CREATE TABLE "ad_impressions_default" PARTITION OF "ad_impressions" DEFAULT;
SELECT zv_ensure_monthly_partitions('ad_impressions', 1, 12);

-- ad_clicks
CREATE TABLE "ad_clicks_p" (LIKE "ad_clicks" INCLUDING DEFAULTS INCLUDING CONSTRAINTS) PARTITION BY RANGE ("occurred_at");
DROP TABLE "ad_clicks";
ALTER TABLE "ad_clicks_p" RENAME TO "ad_clicks";
ALTER TABLE "ad_clicks" ADD CONSTRAINT "ad_clicks_pkey" PRIMARY KEY ("id", "occurred_at");
CREATE INDEX "ad_clicks_campaign_id_occurred_at_idx" ON "ad_clicks"("campaign_id", "occurred_at");
CREATE TABLE "ad_clicks_default" PARTITION OF "ad_clicks" DEFAULT;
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

ALTER TABLE "track_rights_splits" ADD CONSTRAINT "track_rights_splits_share_check" CHECK ("share_bps" BETWEEN 1 AND 10000);
ALTER TABLE "royalty_statement_lines" ADD CONSTRAINT "royalty_statement_lines_share_check" CHECK ("share_bps" BETWEEN 1 AND 10000);
ALTER TABLE "royalty_periods" ADD CONSTRAINT "royalty_periods_share_check" CHECK ("platform_share_bps" BETWEEN 0 AND 10000 AND "period_end" >= "period_start");
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_percent_check" CHECK ("percent_off_bps" IS NULL OR "percent_off_bps" BETWEEN 1 AND 10000);
ALTER TABLE "feature_flags" ADD CONSTRAINT "feature_flags_rollout_check" CHECK ("rollout_percent" BETWEEN 0 AND 100);

-- Pul: manfiy bo'lmasin (ledger_entries bundan mustasno — u ishorali).
ALTER TABLE "plan_prices" ADD CONSTRAINT "plan_prices_amount_check" CHECK ("amount_minor" >= 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_check" CHECK ("amount_minor" >= 0 AND "fee_minor" >= 0 AND "tax_minor" >= 0 AND "refunded_minor" >= 0 AND "refunded_minor" <= "amount_minor");
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount_check" CHECK ("amount_minor" > 0);
ALTER TABLE "payout_requests" ADD CONSTRAINT "payout_requests_amount_check" CHECK ("amount_minor" > 0);
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_amount_check" CHECK ("amount_minor" > 0 AND "net_amount_minor" >= 0);
ALTER TABLE "royalty_statements" ADD CONSTRAINT "royalty_statements_amount_check" CHECK ("amount_minor" >= 0);

-- Izoh faqat bitta obyektga tegishli (trek yoki video).
ALTER TABLE "comments" ADD CONSTRAINT "comments_target_check" CHECK (num_nonnulls("track_id", "video_id") = 1);

-- Foydalanuvchi: til va email normalizatsiyasi.
ALTER TABLE "users" ADD CONSTRAINT "users_locale_check" CHECK ("locale" IN ('uz-Latn', 'uz-Cyrl', 'ru', 'en'));
ALTER TABLE "users" ADD CONSTRAINT "users_email_lower_check" CHECK ("email" IS NULL OR "email" = lower("email"));
ALTER TABLE "promo_codes" ADD CONSTRAINT "promo_codes_code_upper_check" CHECK ("code" = upper("code"));

-- ---------- 3. NULLS NOT DISTINCT ----------
DROP INDEX "royalty_statements_period_id_holder_type_artist_id_label_id_key";
CREATE UNIQUE INDEX "royalty_statements_period_id_holder_type_artist_id_label_id_key"
  ON "royalty_statements"("period_id", "holder_type", "artist_id", "label_id") NULLS NOT DISTINCT;

DROP INDEX "charts_period_genre_id_country_code_period_start_key";
CREATE UNIQUE INDEX "charts_period_genre_id_country_code_period_start_key"
  ON "charts"("period", "genre_id", "country_code", "period_start") NULLS NOT DISTINCT;

-- ---------- 4. Append-only ----------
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

-- ---------- 5. Collation ----------
ALTER TABLE "playlist_tracks" ALTER COLUMN "rank" TYPE VARCHAR(64) COLLATE "C";
