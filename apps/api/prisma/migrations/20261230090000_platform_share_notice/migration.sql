-- Platforma ulushini oshirish: kamida 30 kun oldin xabar, eski stavka shu paytgacha saqlanadi (docs/DB.md "Royalti").
-- Standart ulush oylar bo'yicha tarixi. Jadval bo'sh — `platform_share_bps` sozlamasi hech o'zgarmagan.
CREATE TABLE "platform_share_standards" (
    "id" UUID NOT NULL,
    "share_bps" INTEGER NOT NULL,
    "prev_bps" INTEGER,
    "valid_from" DATE NOT NULL,
    "notified_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "platform_share_standards_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "platform_share_standards_valid_from_key" ON "platform_share_standards"("valid_from");
ALTER TABLE "platform_share_standards" ADD CONSTRAINT "platform_share_standards_bps_check" CHECK ("share_bps" BETWEEN 0 AND 10000);
ALTER TABLE "platform_share_standards" ADD CONSTRAINT "platform_share_standards_month_check" CHECK (EXTRACT(DAY FROM "valid_from") = 1);

ALTER TABLE "platform_share_rates" ADD COLUMN "prev_bps" INTEGER, ADD COLUMN "notified_at" TIMESTAMPTZ(3);
-- Avvalgi yozuvlar uchun orqaga qarab xabar yuborilmaydi.
UPDATE "platform_share_rates" SET "notified_at" = CURRENT_TIMESTAMP;
