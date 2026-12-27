-- Usernamelar (W35): o'zgartirish vaqti, eski nomlar tarixi (yo'naltirish oynasi). Faqat qo'shimcha.
-- Unikallik allaqachon bor: "users_username_live_uniq" ON users (lower(username)) WHERE deleted_at IS NULL.

ALTER TABLE "users" ADD COLUMN "username_set_at" TIMESTAMPTZ(3);

-- Username registrga sezgir emas: saqlash shakli — kichik harf (lower() unikal indeksi tufayli to'qnashuv bo'lmaydi).
UPDATE "users" SET "username" = lower("username") WHERE "username" IS NOT NULL AND "username" <> lower("username");

CREATE TABLE "username_history" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "username" VARCHAR(32) NOT NULL,
    "released_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "username_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "username_history_user_id_idx" ON "username_history"("user_id");
CREATE INDEX "username_history_released_at_idx" ON "username_history"("released_at");
-- `/u/<eski-nom>` qidiruvi va band tekshiruvi (registrsiz).
CREATE INDEX "username_history_lower_username_idx" ON "username_history"(lower("username"), "released_at" DESC);

ALTER TABLE "username_history" ADD CONSTRAINT "username_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
