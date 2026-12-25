-- Erta tinglash: do'kon qaytarishini bekor qilish (Apple REFUND_REVERSED) va admin tiklashi — docs/PRESALE.md §3.
-- Ledger: `refund*` yozuvlarining teskarisi; takroriy qaytarish/tiklash uchun `cycle` (unikal kalitga kiradi).
ALTER TYPE "PresaleLedgerType" ADD VALUE IF NOT EXISTS 'refund_reversal';
ALTER TYPE "PresaleLedgerType" ADD VALUE IF NOT EXISTS 'refund_commission_reversal';
ALTER TYPE "PresaleLedgerType" ADD VALUE IF NOT EXISTS 'refund_store_fee_reversal';

ALTER TABLE "presale_ledger_entries" ADD COLUMN "cycle" INTEGER NOT NULL DEFAULT 0;
DROP INDEX "presale_ledger_entries_purchase_id_type_key";
CREATE UNIQUE INDEX "presale_ledger_entries_purchase_id_type_cycle_key" ON "presale_ledger_entries"("purchase_id", "type", "cycle");

-- Navbatsiz kelgan hodisalar (qaytarish ↔ tiklash) himoyasi: oxirgi qo'llangan hodisa vaqti.
ALTER TABLE "presale_purchases" ADD COLUMN "store_event_at" TIMESTAMPTZ(3);
ALTER TABLE "presale_purchases" ADD COLUMN "restored_at" TIMESTAMPTZ(3);
