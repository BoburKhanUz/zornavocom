# Mobil QA: loyiha tahlili

`apps/mobile`, 2026-12-25 holati. Mahsulot kodi: `package.json`, `app.config.ts`, `src/app` dan o'qilgan.

| Nima | Qiymat |
|---|---|
| Asos | Expo SDK 58 (`~58.1.4`), React Native 0.88.2, React 19.3, TypeScript strict |
| Navigatsiya | expo-router 58, `src/app`: 46 ta ekran marshruti |
| Guruhlar | `(tabs)` — Asosiy, Qidiruv, Kutubxona, Profil; `(auth)` — kirish; qolganlari umumiy Stack |
| Stil | `StyleSheet` + `@/theme` (`@zornavo/brand` tokenlari); NativeWind yo'q |
| Mavzu | Faqat qora fon (`userInterfaceStyle: 'dark'`). Yorug' mavzu mahsulotda yo'q |
| Animatsiya | Reanimated 4.7.1; "Reduce motion" hisobga olinadi |
| Tillar | uz-Latn (asosiy), uz-Cyrl, ru, en |
| Aylantirish | Telefon portretda qulflangan, planshet va ochilgan foldable erkin (`src/lib/responsive.ts`) |
| Demo rejim | `EXPO_PUBLIC_USE_MOCKS=true` — serversiz ishlaydi, istalgan raqam, kod 123456. Productionda taqiqlangan |
| Avvalgi testlar | Jest Expo + RN Testing Library, 51 to'plam / 577 test; emulyator smoke testi GitHub Actions'da |

## Umumiy maket qurilmalari

- `AuthScaffold`, `FormScrollView`, `AccountScreen`, `BillingScreen` — matn maydonli ekranlar va klaviatura.
- `DetailLayout` + `ActionsEnd` + `DetailSkeleton` — albom, artist, pleylist, to'plam.
- `ScreenHeader`, `StackScreen` — sarlavha; `useChromeInset` — pastki panel va mini-pleyer balandligi.
- `contentColumn` (720 dp) — planshetda kontent kengligi; `HIT` (44) — bosish maydoni.

## Muhit cheklovlari

- Bulut konteynerida emulyator ham, macOS ham yo'q. Brauzerdagi audit — react-native-web orqali **simulyatsiya**.
- Haqiqiy Android tekshiruvi GitHub Actions emulyatorida ("Android APK" ishi). iOS uchun macOS kerak.
