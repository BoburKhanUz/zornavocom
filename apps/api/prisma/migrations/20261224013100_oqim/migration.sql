-- Oqim (shaxsiy cheksiz oqim, docs/OQIM.md): play_events manbasi 'oqim', trek audio xususiyatlari, faoliyat teglari,
-- doimiy "yoqmadi" ro'yxati, oxirgi oqim sozlamalari va listener.oqim bayrog'i. Faqat qo'shimcha (additive).
-- PG12+: ADD VALUE tranzaksiya ichida mumkin (yangi qiymat shu tranzaksiyada ishlatilmaydi).
-- AlterEnum
ALTER TYPE "PlaySource" ADD VALUE 'oqim';

-- CreateTable
CREATE TABLE "track_activities" (
    "track_id" UUID NOT NULL,
    "activity" VARCHAR(24) NOT NULL,
    "source" VARCHAR(16) NOT NULL DEFAULT 'artist',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "track_activities_pkey" PRIMARY KEY ("track_id","activity")
);

-- CreateTable
CREATE TABLE "track_audio_features" (
    "track_id" UUID NOT NULL,
    "asset_id" UUID,
    "tempo_bpm" REAL,
    "tempo_confidence" REAL,
    "energy" REAL,
    "loudness_lufs" REAL,
    "dynamic_range_db" REAL,
    "speech_hint" REAL,
    "instrumental_hint" REAL,
    "onset_rate" REAL,
    "analyzed_seconds" INTEGER NOT NULL DEFAULT 0,
    "method" VARCHAR(32) NOT NULL DEFAULT 'dsp-v1',
    "computed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "track_audio_features_pkey" PRIMARY KEY ("track_id")
);

-- CreateTable
CREATE TABLE "user_track_dislikes" (
    "user_id" UUID NOT NULL,
    "track_id" UUID NOT NULL,
    "source" VARCHAR(16) NOT NULL DEFAULT 'oqim',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_track_dislikes_pkey" PRIMARY KEY ("user_id","track_id")
);

-- CreateTable
CREATE TABLE "user_oqim_preferences" (
    "user_id" UUID NOT NULL,
    "settings" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_oqim_preferences_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE INDEX "track_activities_activity_idx" ON "track_activities"("activity");

-- CreateIndex
CREATE INDEX "track_audio_features_energy_idx" ON "track_audio_features"("energy");

-- CreateIndex
CREATE INDEX "track_audio_features_tempo_bpm_idx" ON "track_audio_features"("tempo_bpm");

-- CreateIndex
CREATE INDEX "user_track_dislikes_user_id_created_at_idx" ON "user_track_dislikes"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "user_track_dislikes_track_id_idx" ON "user_track_dislikes"("track_id");

-- AddForeignKey
ALTER TABLE "track_activities" ADD CONSTRAINT "track_activities_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "track_audio_features" ADD CONSTRAINT "track_audio_features_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_track_dislikes" ADD CONSTRAINT "user_track_dislikes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_track_dislikes" ADD CONSTRAINT "user_track_dislikes_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_oqim_preferences" ADD CONSTRAINT "user_oqim_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Qiymat cheklovlari (Prisma sxemasida ifodalanmaydi).
ALTER TABLE "track_activities" ADD CONSTRAINT "track_activities_activity_chk"
  CHECK ("activity" IN ('wake_up', 'commute', 'focus', 'workout', 'relax', 'sleep', 'celebration'));
ALTER TABLE "track_activities" ADD CONSTRAINT "track_activities_source_chk" CHECK ("source" IN ('artist', 'editorial'));
ALTER TABLE "user_track_dislikes" ADD CONSTRAINT "user_track_dislikes_source_chk" CHECK ("source" IN ('oqim', 'menu'));
ALTER TABLE "track_audio_features" ADD CONSTRAINT "track_audio_features_ranges_chk" CHECK (
  ("energy" IS NULL OR "energy" BETWEEN 0 AND 1)
  AND ("speech_hint" IS NULL OR "speech_hint" BETWEEN 0 AND 1)
  AND ("instrumental_hint" IS NULL OR "instrumental_hint" BETWEEN 0 AND 1)
  AND ("tempo_bpm" IS NULL OR "tempo_bpm" BETWEEN 20 AND 300)
);

INSERT INTO "feature_flags" ("id", "key", "description", "enabled", "rollout_percent", "targeting", "is_public", "created_at", "updated_at")
VALUES (gen_random_uuid(), 'listener.oqim', 'Tinglovchi: bosh sahifadagi shaxsiy cheksiz oqim (web + mobil)', true, 100, '{}'::jsonb, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
