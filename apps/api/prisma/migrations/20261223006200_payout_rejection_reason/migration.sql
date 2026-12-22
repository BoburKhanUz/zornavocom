-- To'lov rekvizitini rad etish sababi (admin → studio). Faqat qo'shimcha ustun.
ALTER TABLE "payout_accounts" ADD COLUMN "rejection_reason" VARCHAR(500);
