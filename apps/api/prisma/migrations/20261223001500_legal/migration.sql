-- Huquqiy hujjatlarni qabul qilish (W15): tinglovchi oferta/maxfiylik versiyasini qabul qilgani — versiya, xesh, vaqt, IP.
-- Faqat qo'shimcha (additive) o'zgarish.
-- CreateTable
CREATE TABLE "user_terms_acceptances" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "version" INTEGER NOT NULL,
    "locale" VARCHAR(8) NOT NULL,
    "text_sha256" VARCHAR(64),
    "source" VARCHAR(32) NOT NULL,
    "ip" INET,
    "user_agent" VARCHAR(512),
    "accepted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_terms_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_terms_acceptances_version_id_idx" ON "user_terms_acceptances"("version_id");

-- CreateIndex
CREATE INDEX "user_terms_acceptances_user_id_code_accepted_at_idx" ON "user_terms_acceptances"("user_id", "code", "accepted_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "user_terms_acceptances_user_id_version_id_key" ON "user_terms_acceptances"("user_id", "version_id");

-- AddForeignKey
ALTER TABLE "user_terms_acceptances" ADD CONSTRAINT "user_terms_acceptances_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_terms_acceptances" ADD CONSTRAINT "user_terms_acceptances_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "contract_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Qabul yozuvi dalil: o'zgartirilmaydi (o'chirish faqat foydalanuvchi bilan birga — CASCADE).
CREATE OR REPLACE FUNCTION zv_terms_acceptance_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'user_terms_acceptances: qabul yozuvini o''zgartirish taqiqlangan' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER "user_terms_acceptances_guard" BEFORE UPDATE ON "user_terms_acceptances"
  FOR EACH ROW EXECUTE FUNCTION zv_terms_acceptance_guard();
