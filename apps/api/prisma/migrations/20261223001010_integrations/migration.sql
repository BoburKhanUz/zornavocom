-- Integratsiyalar seyfi (admin panel → Integratsiyalar). Qiymatlar ilova darajasida shifrlangan (AES-256-GCM).
CREATE TABLE "integration_secrets" (
    "integration" VARCHAR(64) NOT NULL,
    "field" VARCHAR(64) NOT NULL,
    "value_enc" TEXT NOT NULL,
    "last4" VARCHAR(8),
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integration_secrets_pkey" PRIMARY KEY ("integration","field")
);

CREATE TABLE "integration_states" (
    "integration" VARCHAR(64) NOT NULL,
    "last_test_at" TIMESTAMPTZ(3),
    "last_test_ok" BOOLEAN,
    "last_test_code" VARCHAR(32),
    "last_test_detail" VARCHAR(200),
    "last_test_latency_ms" INTEGER,
    "last_test_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integration_states_pkey" PRIMARY KEY ("integration")
);

-- Shifrlangan qiymat formati: v<versiya>:<iv>:<teg>:<shifr> (ochiq matn tasodifan yozilmasin).
ALTER TABLE "integration_secrets" ADD CONSTRAINT "integration_secrets_value_enc_format" CHECK ("value_enc" ~ '^v[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]*$');
