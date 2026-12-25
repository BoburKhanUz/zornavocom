# Mobil QA: skill va vositalar

Claude Code 2.1.358 da tekshirilgan (2026-12-25).

## Tashqi skill'lar

| Repo | Holat | Izoh |
|---|---|---|
| https://github.com/Lucifer-iron/expo-qa-testing | O'RNATILDI | `.claude/skills/expo-qa-testing`, commit `7e2f648`, MIT. SKILL.md, `references/` va ikkala skript o'qildi: faqat fayl o'qiydi/yozadi, tarmoqqa chiqmaydi. Chaqirish: `/expo-qa-testing` |
| https://github.com/obatried/mobile-taste | BLOCKED | Repo'ni sessiyaga ulash ruxsat tekshiruvida rad etildi. Tarkibi o'qilmadi, shuning uchun o'rnatilmadi ham, baholanmadi ham |
| https://github.com/RamboWasReal/react-native-preflight | BLOCKED | Xuddi shunday |

`expo-qa-testing` cheklovlari:

- Namunaviy testID xaritasi va `tests/e2e/*.yaml` boshqa ilova uchun yozilgan — bizda ishga tushirilmaydi.
- `enforce-testids.js` bizning kodda 168 ta "buzilish" ko'rsatadi. U matn bo'yicha qidiradi va o'z komponentlarimizni (`Button`,
  `PressableScale` atrofi) ajratmaydi, shuning uchun CI to'sig'i qilinmadi. testID oqimlarga kerak joylarga qo'yildi va
  `mobile:qa:check` ularning kodda borligini tekshiradi.

## Loyiha skill'lari (`.claude/skills/`)

Bloklangan ikki repo vazifasini shular bajaradi. Beshalasi ham `claude -p "/nom"` bilan chaqirilib, yuklangani tasdiqlandi.

| Buyruq | Vazifa |
|---|---|
| `/mobile-audit` | Ekranlarni tekshiradi, kod o'zgartirmaydi |
| `/mobile-fix` | Topilgan xatoni loyiha naqshlari bilan tuzatadi |
| `/mobile-test` | Typecheck, lint, komponent testlari, Maestro |
| `/mobile-screenshots` | Surat olish va baseline bilan solishtirish |
| `/mobile-report` | Natijalardan hisobot |

## Vositalar

| Vosita | Holat |
|---|---|
| Jest Expo 58, RN Testing Library 14 | Bor edi, ishlatildi |
| Playwright 1.63.0 + Chromium | Qo'shildi (dev) — brauzer auditi |
| pixelmatch 7, pngjs 7 | Qo'shildi (dev) — surat farqi |
| Maestro CLI 2.14.0 | Bulut konteynerida o'rnatib bo'lmadi (yuklash 403). GitHub Actions emulyatorida o'rnatiladi |
| Android emulyator | Faqat GitHub Actions'da |
| iOS Simulator | BLOCKED — macOS kerak |

## Buyruqlar (repo ildizidan)

```bash
npm run mobile:qa
```

`mobile:qa:unit`, `mobile:qa:check`, `mobile:qa:audit`, `mobile:qa:visual`, `mobile:qa:android`, `mobile:qa:ios` — alohida bosqichlar.
To'liq matritsa: `npm run mobile:qa -- --full`. Chiqish kodi 3 — BLOCKED (muhit yo'q), bu "o'tdi" degani emas.
