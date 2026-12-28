-- Telegram bot: kirish va bildirishnomalar kanali.
ALTER TYPE "NotificationChannel" ADD VALUE IF NOT EXISTS 'telegram';

CREATE TABLE "telegram_chats" (
    "telegram_id" VARCHAR(20) NOT NULL,
    "user_id" UUID,
    "phone" VARCHAR(20),
    "username" VARCHAR(64),
    "first_name" VARCHAR(128),
    "locale" VARCHAR(16),
    "blocked_at" TIMESTAMPTZ(3),
    "linked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "telegram_chats_pkey" PRIMARY KEY ("telegram_id")
);

CREATE UNIQUE INDEX "telegram_chats_user_id_key" ON "telegram_chats"("user_id");

ALTER TABLE "telegram_chats" ADD CONSTRAINT "telegram_chats_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
