---
name: mobile-screenshots
description: Mobil ekranlar suratini oladi, tasdiqlangan baseline bilan solishtiradi va farqlarni ko‘rsatadi. Ishlating — "suratlarni ol", "vizual farq bormi", "baseline".
---

# Mobil suratlar

1. `npm run mobile:qa:audit -- --variants=no --profiles=android-320x640,ios-393x852`
2. `npm run mobile:qa:visual` — farqlar `apps/mobile/screenshots/diff/` da, chiqish kodi 1.
3. Har bir farqda baseline va current suratini Read bilan oching: kutilgan o'zgarishmi yoki xatomi — ayting.
4. Baseline faqat foydalanuvchi o'zgarishni tasdiqlagandan keyin yangilanadi:
   `npm run mobile:qa:visual -- --approve=<surat nomlari> --reason="nega o'zgardi"`. Taqqoslash yiqilgani uchun `--approve=all`
   qilish — taqiqlangan.

Surat olinmagan bo'lsa, "ko'rib tekshirdim" demang.
