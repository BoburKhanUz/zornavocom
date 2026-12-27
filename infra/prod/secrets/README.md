# Shifrlangan muhit fayllari

Bu papkada faqat **sops + age** bilan shifrlangan fayllar turadi:

- `production.env.sops`
- `staging.env.sops`

Ochiq `.env` fayllar git'ga hech qachon qo'yilmaydi (CI'da gitleaks tekshiradi).
Yaratish, tahrirlash va kalitlarni boshqarish: [`infra/SECURITY.md`](../../SECURITY.md) va `infra/prod/secrets.sh`.
