-- AI artist va AI yaratgan qo'shiq belgisi (tinglovchiga "AI" deb ko'rsatiladi).
ALTER TABLE "artists" ADD COLUMN "is_ai" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tracks" ADD COLUMN "is_ai" BOOLEAN NOT NULL DEFAULT false;
