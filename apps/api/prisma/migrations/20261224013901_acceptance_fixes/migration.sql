-- W39 (ACCEPTANCE-REPORT I-1, I-2): additive.

-- I-1: bitta chiqarib olish so'rovi uchun faqat bitta faol (processing | paid) to'lov — parallel tasdiq ikki marta
-- to'lamasin (ilovadagi holat o'tishiga qo'shimcha DB kafolati).
CREATE UNIQUE INDEX "payouts_payout_request_active_key" ON "payouts" ("payout_request_id")
  WHERE "payout_request_id" IS NOT NULL AND "status" IN ('processing', 'paid');

-- I-2: yagona super admin bootstrap'i. Faqat `admins.create` / `roles.grant` uchun, faqat tizimda boshqa tasdiqlovchi
-- bo'lmaganda (ilovada tekshiriladi) so'rovchi o'zi tasdiqlashi mumkin; bunday qaror `bootstrap = true` bilan belgilanadi.
ALTER TABLE "approval_requests" ADD COLUMN "bootstrap" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "approval_requests" DROP CONSTRAINT "approval_requests_four_eyes_check";
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_four_eyes_check"
  CHECK ("approved_by_id" IS NULL OR "approved_by_id" <> "requested_by_id" OR "bootstrap");
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_bootstrap_action_check"
  CHECK (NOT "bootstrap" OR "action_type" IN ('admins.create', 'roles.grant'));
