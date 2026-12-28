-- Artist/leybl bilan kelishilgan alohida platforma ulushi va hisobotda qo'llangan ulush.
ALTER TABLE "royalty_statements" ADD COLUMN "platform_share_bps" INTEGER;

CREATE TABLE "platform_share_rates" (
    "id" UUID NOT NULL,
    "holder_type" "RightsHolderType" NOT NULL,
    "artist_id" UUID,
    "label_id" UUID,
    "share_bps" INTEGER,
    "valid_from" DATE NOT NULL,
    "note" VARCHAR(255),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "platform_share_rates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "platform_share_rates_artist_id_valid_from_key" ON "platform_share_rates"("artist_id", "valid_from");
CREATE UNIQUE INDEX "platform_share_rates_label_id_valid_from_key" ON "platform_share_rates"("label_id", "valid_from");

ALTER TABLE "platform_share_rates" ADD CONSTRAINT "platform_share_rates_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "platform_share_rates" ADD CONSTRAINT "platform_share_rates_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "platform_share_rates" ADD CONSTRAINT "platform_share_rates_holder_check" CHECK (
  (holder_type = 'artist' AND artist_id IS NOT NULL AND label_id IS NULL) OR (holder_type = 'label' AND label_id IS NOT NULL AND artist_id IS NULL));
ALTER TABLE "platform_share_rates" ADD CONSTRAINT "platform_share_rates_bps_check" CHECK ("share_bps" IS NULL OR "share_bps" BETWEEN 0 AND 10000);
ALTER TABLE "platform_share_rates" ADD CONSTRAINT "platform_share_rates_month_check" CHECK (EXTRACT(DAY FROM "valid_from") = 1);
