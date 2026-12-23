-- Hamkorlikdagi pleylistlar: egasi taklif havolasi orqali boshqa foydalanuvchilarni treklarni tahrirlashga qo'shadi.
-- Faqat qo'shimcha o'zgarishlar (mavjud qatorlar: collaborative = false, collab_token = NULL).
ALTER TABLE "playlists" ADD COLUMN "collaborative" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "playlists" ADD COLUMN "collab_token" VARCHAR(32);
CREATE UNIQUE INDEX "playlists_collab_token_key" ON "playlists"("collab_token");

CREATE TABLE "playlist_collaborators" (
    "playlist_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "added_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "playlist_collaborators_pkey" PRIMARY KEY ("playlist_id","user_id")
);
CREATE INDEX "playlist_collaborators_user_id_added_at_idx" ON "playlist_collaborators"("user_id", "added_at" DESC);

ALTER TABLE "playlist_collaborators" ADD CONSTRAINT "playlist_collaborators_playlist_id_fkey" FOREIGN KEY ("playlist_id") REFERENCES "playlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "playlist_collaborators" ADD CONSTRAINT "playlist_collaborators_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
