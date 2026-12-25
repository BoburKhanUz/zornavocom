---
name: mobile-report
description: Oxirgi mobil QA natijalaridan hisobot tayyorlaydi (PASS / FAIL / BLOCKED / NOT TESTED). Ishlating — "mobil QA hisoboti", "relizga tayyormi".
---

# Mobil QA hisoboti

1. `apps/mobile/.mobile-qa/` dagi `report.md`, `capture.json`, `compare.json`, `maestro-*.json` ni o'qing. Yo'q yoki oxirgi
   commitdan eski bo'lsa — avval `npm run mobile:qa`.
2. Haqiqiy Android: `gh api` bilan shu commit uchun "Android APK" ishining holatini tekshiring.
3. `docs/mobile-qa/MOBILE_RESPONSIVE_AUDIT.md` jadvallarini shu natijalar bilan yangilang. Holatlar: PASS (ishga tushdi va o'tdi),
   FAIL, BLOCKED (muhit yo'q), NOT TESTED. Brauzer simulyatsiyasi, emulyator va haqiqiy qurilmani alohida ustunda yozing.
4. Raqamni fayldan oling, xotiradan emas.
