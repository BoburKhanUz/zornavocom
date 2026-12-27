-- Erta tinglash (presale): docs/PRESALE.md. Tushum alohida hisobda (presale_ledger_entries), royalti puliga qo'shilmaydi.
-- Eslatma: ALTER TYPE ... ADD VALUE tranzaksiyada bajariladi, lekin yangi qiymat shu migratsiyada ishlatilmaydi.

-- CreateEnum
CREATE TYPE "PresaleStatus" AS ENUM ('draft', 'pending_review', 'approved', 'rejected', 'live', 'ended', 'cancelled');

-- CreateEnum
CREATE TYPE "PresalePurchaseStatus" AS ENUM ('pending', 'paid', 'failed', 'canceled', 'refunded');

-- CreateEnum
CREATE TYPE "PresaleRefundState" AS ENUM ('none', 'requested', 'manual_required', 'refunded');

-- CreateEnum
CREATE TYPE "PresaleLabelApproval" AS ENUM ('not_required', 'pending', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "PresaleLedgerType" AS ENUM ('sale', 'commission', 'store_fee', 'refund', 'refund_commission', 'refund_store_fee', 'payout');

-- AlterEnum
ALTER TYPE "PaymentPurpose" ADD VALUE 'presale';

-- CreateTable
CREATE TABLE "presales" (
    "id" UUID NOT NULL,
    "album_id" UUID NOT NULL,
    "preview_track_id" UUID,
    "artist_id" UUID NOT NULL,
    "label_id" UUID,
    "created_by_user_id" UUID,
    "price_minor" BIGINT NOT NULL,
    "allow_pay_more" BOOLEAN NOT NULL DEFAULT true,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "premiere_at" TIMESTAMPTZ(3) NOT NULL,
    "original_premiere_at" TIMESTAMPTZ(3),
    "status" "PresaleStatus" NOT NULL DEFAULT 'draft',
    "rights_warranty_accepted_at" TIMESTAMPTZ(3),
    "rights_warranty_by_user_id" UUID,
    "label_approval" "PresaleLabelApproval" NOT NULL DEFAULT 'not_required',
    "label_decided_by_id" UUID,
    "label_decided_at" TIMESTAMPTZ(3),
    "label_note" TEXT,
    "rejection_reason" TEXT,
    "cancel_reason" TEXT,
    "submitted_at" TIMESTAMPTZ(3),
    "decided_at" TIMESTAMPTZ(3),
    "decided_by_id" UUID,
    "live_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "supporter_seq" INTEGER NOT NULL DEFAULT 0,
    "preview_asset_id" UUID,
    "reminder24_sent_at" TIMESTAMPTZ(3),
    "reminder1_sent_at" TIMESTAMPTZ(3),
    "last_digest_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "presales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "presale_purchases" (
    "id" UUID NOT NULL,
    "presale_id" UUID NOT NULL,
    "user_id" UUID,
    "status" "PresalePurchaseStatus" NOT NULL DEFAULT 'pending',
    "provider" "BillingProvider" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "base_price_minor" BIGINT NOT NULL,
    "pay_more_minor" BIGINT NOT NULL DEFAULT 0,
    "payment_id" UUID,
    "store_transaction_id" VARCHAR(255),
    "store_product_id" VARCHAR(150),
    "supporter_number" INTEGER,
    "refund_state" "PresaleRefundState" NOT NULL DEFAULT 'none',
    "refund_reason" VARCHAR(500),
    "refunded_at" TIMESTAMPTZ(3),
    "device_install_id" VARCHAR(128),
    "ip" VARCHAR(64),
    "paid_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "presale_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "presale_reminders" (
    "presale_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "presale_reminders_pkey" PRIMARY KEY ("presale_id","user_id")
);

-- CreateTable
CREATE TABLE "presale_ledger_entries" (
    "id" UUID NOT NULL,
    "presale_id" UUID NOT NULL,
    "artist_id" UUID NOT NULL,
    "purchase_id" UUID,
    "type" "PresaleLedgerType" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "available_at" TIMESTAMPTZ(3) NOT NULL,
    "note" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "presale_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "presale_preview_views" (
    "presale_id" UUID NOT NULL,
    "viewer_key" VARCHAR(80) NOT NULL,
    "user_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "presale_preview_views_pkey" PRIMARY KEY ("presale_id","viewer_key")
);

-- CreateIndex
CREATE UNIQUE INDEX "presales_album_id_key" ON "presales"("album_id");

-- CreateIndex
CREATE INDEX "presales_status_starts_at_idx" ON "presales"("status", "starts_at");

-- CreateIndex
CREATE INDEX "presales_status_premiere_at_idx" ON "presales"("status", "premiere_at");

-- CreateIndex
CREATE INDEX "presales_artist_id_idx" ON "presales"("artist_id");

-- CreateIndex
CREATE INDEX "presales_label_id_label_approval_idx" ON "presales"("label_id", "label_approval");

-- CreateIndex
CREATE UNIQUE INDEX "presale_purchases_payment_id_key" ON "presale_purchases"("payment_id");

-- CreateIndex
CREATE INDEX "presale_purchases_presale_id_status_idx" ON "presale_purchases"("presale_id", "status");

-- CreateIndex
CREATE INDEX "presale_purchases_user_id_status_idx" ON "presale_purchases"("user_id", "status");

-- CreateIndex
CREATE INDEX "presale_purchases_status_created_at_idx" ON "presale_purchases"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "presale_purchases_presale_id_supporter_number_key" ON "presale_purchases"("presale_id", "supporter_number");

-- CreateIndex
CREATE UNIQUE INDEX "presale_purchases_provider_store_transaction_id_key" ON "presale_purchases"("provider", "store_transaction_id");

-- CreateIndex
CREATE INDEX "presale_reminders_user_id_idx" ON "presale_reminders"("user_id");

-- CreateIndex
CREATE INDEX "presale_ledger_entries_artist_id_available_at_idx" ON "presale_ledger_entries"("artist_id", "available_at");

-- CreateIndex
CREATE INDEX "presale_ledger_entries_presale_id_type_idx" ON "presale_ledger_entries"("presale_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "presale_ledger_entries_purchase_id_type_key" ON "presale_ledger_entries"("purchase_id", "type");

-- AddForeignKey
ALTER TABLE "presales" ADD CONSTRAINT "presales_album_id_fkey" FOREIGN KEY ("album_id") REFERENCES "albums"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presales" ADD CONSTRAINT "presales_preview_track_id_fkey" FOREIGN KEY ("preview_track_id") REFERENCES "tracks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presales" ADD CONSTRAINT "presales_artist_id_fkey" FOREIGN KEY ("artist_id") REFERENCES "artists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presales" ADD CONSTRAINT "presales_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presale_purchases" ADD CONSTRAINT "presale_purchases_presale_id_fkey" FOREIGN KEY ("presale_id") REFERENCES "presales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presale_purchases" ADD CONSTRAINT "presale_purchases_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presale_purchases" ADD CONSTRAINT "presale_purchases_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presale_reminders" ADD CONSTRAINT "presale_reminders_presale_id_fkey" FOREIGN KEY ("presale_id") REFERENCES "presales"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presale_reminders" ADD CONSTRAINT "presale_reminders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presale_ledger_entries" ADD CONSTRAINT "presale_ledger_entries_presale_id_fkey" FOREIGN KEY ("presale_id") REFERENCES "presales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presale_ledger_entries" ADD CONSTRAINT "presale_ledger_entries_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "presale_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "presale_preview_views" ADD CONSTRAINT "presale_preview_views_presale_id_fkey" FOREIGN KEY ("presale_id") REFERENCES "presales"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Bir foydalanuvchi bir presale'ni faqat bir marta sotib oladi (to'langan xaridlar bo'yicha).
CREATE UNIQUE INDEX "presale_purchases_paid_user_uniq" ON "presale_purchases" ("presale_id", "user_id") WHERE "status" = 'paid';
-- Bitta foydalanuvchida bitta presale uchun bitta kutilayotgan checkout.
CREATE UNIQUE INDEX "presale_purchases_pending_user_uniq" ON "presale_purchases" ("presale_id", "user_id") WHERE "status" = 'pending';

ALTER TABLE "presales" ADD CONSTRAINT "presales_price_positive" CHECK ("price_minor" > 0);
ALTER TABLE "presales" ADD CONSTRAINT "presales_window_order" CHECK ("starts_at" < "premiere_at");
ALTER TABLE "presale_purchases" ADD CONSTRAINT "presale_purchases_amounts" CHECK ("amount_minor" > 0 AND "pay_more_minor" >= 0 AND "amount_minor" = "base_price_minor" + "pay_more_minor");
-- Qo'llab-quvvatlovchi raqami faqat pul yechilgan xaridda (paid; qaytarilgan yoki qaytarish kutilayotgan — canceled+refund_state).
ALTER TABLE "presale_purchases" ADD CONSTRAINT "presale_purchases_supporter_paid" CHECK ("supporter_number" IS NULL OR "status" IN ('paid', 'refunded') OR ("status" = 'canceled' AND "paid_at" IS NOT NULL));
