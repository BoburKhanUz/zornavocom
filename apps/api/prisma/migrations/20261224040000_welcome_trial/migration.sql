-- Xush kelibsiz Premium sinovi (`welcome_trial_days` sozlamasi): yangi foydalanuvchiga N kun bepul Premium.
-- `premium_until` (keshlangan Premium muddati) ham shu vaqtgacha qo'yiladi — ijro/sifat/offline tekshiruvlari o'zgarmaydi.
ALTER TABLE "users" ADD COLUMN "welcome_trial_started_at" TIMESTAMPTZ(3);
ALTER TABLE "users" ADD COLUMN "welcome_trial_ends_at" TIMESTAMPTZ(3);

-- Eslatmalar (tugashidan 3 va 1 kun oldin) worker sweep'ida shu ustun bo'yicha qidiriladi.
CREATE INDEX "users_welcome_trial_ends_at_idx" ON "users" ("welcome_trial_ends_at") WHERE "welcome_trial_ends_at" IS NOT NULL;
