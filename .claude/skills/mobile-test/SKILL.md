---
name: mobile-test
description: Mobil testlarni ishga tushiradi — typecheck, lint, komponent testlari va muhit bo‘lsa Maestro (Android/iOS). Ishlating — mobil kod o‘zgargandan keyin.
---

# Mobil testlar

1. Parallel: `pnpm --filter @zornavo/mobile typecheck`, `pnpm --filter @zornavo/mobile lint`, `npm run mobile:qa:unit`,
   `npm run mobile:qa:check`.
2. `npm run mobile:qa:android` / `npm run mobile:qa:ios` — faqat emulyator/simulyator va Maestro bor joyda. Chiqish kodi 3 =
   BLOCKED: sababini ayting, PASS demang. Bulutda emulyator yo'q — Android oqimlari GitHub'dagi "Android APK" ishida yuradi
   (artefakt `maestro-android-*`).
3. Hammasi birga: `npm run mobile:qa` (yoki `-- --full`).

Testni o'chirib yoki yumshatib "yashil" qilmang.
