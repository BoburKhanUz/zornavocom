---
name: mobile-audit
description: Mobil ilovaning barcha ekranlarini turli o‘lcham, shrift, til va holatlarda tekshiradi va topilmalarni sababi bilan beradi (kodni o‘zgartirmaydi). Ishlating — "mobil ekranlarni tekshir", "responsive audit", "kichik telefonda qanday ko‘rinadi".
---

# Mobil audit

Faqat tekshiradi, kod o'zgartirmaydi.

1. `npm run mobile:qa:check` — yangi ekran `scripts/mobile-qa/screens.js` ga qo'shilganmi.
2. `npm run mobile:qa:audit` (4 asosiy profil, ~4 daqiqa) yoki `npm run mobile:qa:audit -- --full` (barcha profil, ~8 daqiqa).
   Bitta ekran: `npm run mobile:qa:audit -- --screens=home,album --profiles=android-320x640`.
3. `apps/mobile/.mobile-qa/capture.json` dagi `level: error` topilmalarni o'qing.
4. Avtomat hamma narsani ko'rmaydi: `apps/mobile/screenshots/current/` dagi 320x640, `font150` va `ru` suratlarini Read bilan
   oching — so'z o'rtasidan bo'lingan matn, tekislanmagan tugma, bo'sh joy kabi narsalarni qidiring.
5. Har topilma: ekran, profil, sabab (fayl:qator), foydalanuvchiga ta'siri. Simulyatsiya cheklovlarini (native Switch, haqiqiy
   klaviatura) xato deb yozmang.

Bu brauzerdagi simulyatsiya — "qurilmada tekshirildi" demang.
