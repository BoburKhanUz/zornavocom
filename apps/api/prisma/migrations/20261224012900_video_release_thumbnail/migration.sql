-- Videolar: relizga (albom) bog'lash va alohida muqova kadri (16:9) foydalanish turi. Faqat qo'shimcha.
ALTER TYPE "MediaUsage" ADD VALUE IF NOT EXISTS 'video_thumbnail';

ALTER TABLE "videos" ADD COLUMN "album_id" UUID;
ALTER TABLE "videos" ADD CONSTRAINT "videos_album_id_fkey" FOREIGN KEY ("album_id") REFERENCES "albums"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "videos_album_id_idx" ON "videos"("album_id");
