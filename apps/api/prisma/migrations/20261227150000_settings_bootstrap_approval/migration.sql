-- Yagona super admin sezgir sozlamalarni ham o'zi (step-up va audit bilan) tasdiqlay oladi: `settings.update`.
-- Boshqa tasdiqlovchi yo'qligini ilova tekshiradi (ApprovalService.bootstrapAllowed).
ALTER TABLE "approval_requests" DROP CONSTRAINT "approval_requests_bootstrap_action_check";
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_bootstrap_action_check"
  CHECK (NOT "bootstrap" OR "action_type" IN ('admins.create', 'roles.grant', 'settings.update'));
