-- SEC2-N13: ochiq GET /flags faqat aniq "public" deb belgilangan bayroqlarni ko'rsatadi.
ALTER TABLE "feature_flags" ADD COLUMN "is_public" BOOLEAN NOT NULL DEFAULT false;
