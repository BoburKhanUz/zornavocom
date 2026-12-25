# @zornavo/mobile — Zornavo tinglovchi ilovasi (iOS / Android)

Expo SDK 58 + Expo Router, TypeScript (strict), react-native-track-player, Reanimated 4,
Gesture Handler 3, TanStack Query, Zustand, i18next (uz-Latn, uz-Cyrl, ru, en).

## Tezkor start

```bash
pnpm install                                   # monorepo ildizida
pnpm -F @zornavo/brand -F @zornavo/shared build # paketlar dist/ dan import qilinadi
pnpm -F @zornavo/mobile dev                    # Metro (dev client uchun)
pnpm -F @zornavo/mobile web                    # brauzerda dizayn ko'rigi (audio: HTMLAudio)
```

| Skript | Nima qiladi |
| --- | --- |
| `dev` | `expo start --dev-client` |
| `build` | `tsc --noEmit` + `expo export --platform web` (CI tekshiruvi) |
| `typecheck` / `lint` / `test` | TS, ESLint (0 warning), Jest (jest-expo) |

### Mock rejim (faqat aniq yoqilganda)

`EXPO_PUBLIC_USE_MOCKS=true` — tarmoq o'rniga `src/api/mock/server.ts` ishlaydi. Kodda standart **o'chiq**;
lokal `expo start` uchun `apps/mobile/.env.development` uni yoqadi. `production` profili (APP_ENV=production)
mock bilan yig'ilmaydi: `app.config.ts` build'ni to'xtatadi, ilova esa ishga tushishda rad etadi.
U `packages/shared` Zod sxemalariga mos javob qaytaradi va haqiqiy API kabi xatolarni beradi.

- SMS kodi: **123456**
- `+998 90 000 00 00` — `CAPTCHA_REQUIRED` qaytaradi (Turnstile oqimini sinash uchun)
- Email: `demo@zornavo.com` / `zornavo123`
- Bir raqamga 60 soniyada bir martadan ko'p kod so'ralsa — `429 TOO_MANY_REQUESTS`
- Demo audio `assets/audio/*.mp3` — `assets/source/gen-demo-audio.py` bilan sintez qilingan (litsenziya muammosi yo'q)
- Mock muqovalar (`assets/mock-covers/`, ~2 MB) va demo audio faqat `EXPO_PUBLIC_USE_MOCKS=true` bilan yig'ilgan bundle'ga
  kiradi: aks holda `metro-mock-assets.js` `src/api/mock/{coverAssets,audioAssets}.ts` ni bo'sh `*.stub.ts` ga almashtiradi
  (production va API'ga ulangan preview APK/IPA'da yo'q). Muhitni o'zgartirgach: `expo start --clear`.

Haqiqiy API: `EXPO_PUBLIC_USE_MOCKS=false EXPO_PUBLIC_API_URL=https://api.zornavo.com`.

## Qurilmada ishga tushirish (dev client + EAS)

react-native-track-player native modul, shuning uchun **Expo Go ishlamaydi** — dev client kerak.

```bash
npm i -g eas-cli && eas login
cd apps/mobile
eas build --profile development --platform android   # yoki ios (Apple hisob kerak)
eas build --profile development-simulator --platform ios
pnpm dev                                              # dev client'dan Metro'ga ulaning
```

Lokal native build (Xcode / Android Studio o'rnatilgan bo'lsa): `npx expo run:android` yoki `npx expo run:ios`.

Profillar (`eas.json`): `development` (dev client, mocks), `preview` (APK, staging API),
`production` (store, `https://api.zornavo.com`, autoIncrement). Bundle ID: `com.zornavo.app`
(`.dev` / `.preview` qo'shimchalari bir qurilmada yonma-yon o'rnatish uchun).

## Monorepo / Metro

- pnpm izolyatsiyalangan `node_modules` bilan ishlaydi (SDK 54+): `nodeLinker: hoisted` kerak emas.
- SDK 52+ Metro monorepoga avtomatik sozlanadi (`watchFolders`, `nodeModulesPaths`), shu sabab
  `metro.config.js` faqat `getDefaultConfig` dan iborat. SDK 55+ da autolinking modul resolution ham avtomatik.
- `@zornavo/shared` va `@zornavo/brand` `dist/` orqali import qilinadi — o'zgartirgandan so'ng
  `pnpm -F @zornavo/shared build` qiling (Turborepo `dev` buni kuzatadi).
- Kirish nuqtasi `index.ts`: produksiyada `console.log` o'chiriladi, playback service ro'yxatdan
  o'tadi, so'ng `expo-router/entry` yuklanadi.

## Tuzilma

```
src/app/            Expo Router ekranlari: (tabs), (auth), album, artist, collection, playlist, track
src/api/            tiplangan klient (refresh rotation), mock server, React Query hook'lari
src/auth/           telefon maskasi/validatsiya, auth oqimlari, token saqlash
src/player/         Zustand store (sof, test qilinadigan), engine.native (RNTP) / engine.web
src/components/     UI primitivlar, TrackRow (swipe/long-press), sheets, FullPlayer, MiniPlayer
src/lib/            qidiruv (lotin↔kirill), deep link validatsiya, offline shifrlash, logger
src/i18n/           4 til, tiplangan kalitlar (kalitlar uz-Latn.ts dan)
plugins/            with-track-player (background audio), with-zornavo-native (loopback http, rington ruxsatlari)
modules/            local Expo modullar: zornavo-offline (iOS+Android), zornavo-ringtone, zornavo-audio-fx (Android)
```

## Xavfsizlik

- Tokenlar **faqat** `expo-secure-store` da (Keychain / Keystore, `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`),
  Android backup o'chirilgan. Vebda tokenlar faqat xotirada (localStorage ishlatilmaydi — ESLint qoidasi).
- Bearer + refresh rotation; bir vaqtdagi so'rovlar bitta refresh'ni kutadi; `REFRESH_TOKEN_REUSED`
  yoki boshqa 4xx refresh javobida sessiya darhol tugatiladi va kesh/pleyer tozalanadi.
- Bundle'da maxfiy kalit yo'q: `EXPO_PUBLIC_*` faqat ommaviy qiymatlar (Turnstile site key, OAuth client ID).
- Produksiyada faqat HTTPS: `assertSecureBaseUrl`, iOS ATS (`NSAllowsLocalNetworking` faqat dev),
  Android `usesCleartextTraffic: false`.
- Deep link'lar `+native-intent.tsx` + `src/lib/deeplink.ts`: faqat `https://zornavo.com` / `www`,
  `zornavo://` sxemasi va ma'lum marshrutlar (UUID tekshiruvi, `..`, `\\`, port, userinfo rad etiladi).
- Offline yuklamalar: AES-256-GCM (`@noble/ciphers`), qurilmaga xos 32 baytli kalit secure-store'da,
  AAD = trackId, server litsenziyasi (`/downloads`) muddati. Batafsil — quyidagi "Offline HLS" bo'limi.

### Offline HLS (AES-128)

API yuklab olish uchun ham shifrlangan HLS (`index.m3u8` + MPEG-TS segmentlar, `#EXT-X-KEY` → `/media/keys/:id`)
qaytaradi. `src/features/offlineDownloads.ts` + `src/lib/offline/hls.ts`:

1. `POST /downloads` → litsenziya (`url`, `keyIds`, `licenseExpiresAt`).
2. Playlist (master bo'lsa — eng yaxshi variant), CDN imzosi (`?exp&p&sig`) nisbiy segmentlarga ko'chiriladi.
3. Kalit: faqat litsenziya `active` va muddati o'tmagan bo'lsa; kalit URI yo'li `/media/keys/<uuid>` va ID
   litsenziyadagi `keyIds` ichida bo'lishi shart. Kalit playlist URI'sidan emas, ID bo'yicha ilovaning o'z API'sidan
   (bearer + `X-Device-Id`) olinadi — soxta playlist tokenni begona hostga yubora olmaydi. Kalit diskka yozilmaydi.
4. Segmentlar (4 parallel) → AES-128-CBC ochish (IV: aniq yoki media-sequence) → MPEG-TS demux → AAC → **M4A** (MP4,
   to'liq sample jadvali, `moov` oldinda) → AES-256-GCM (qurilma kaliti) bilan bitta `offline/<trackId>.zdl` fayl.
5. Har qanday xatoda hech narsa saqlanmaydi va serverdagi litsenziya bo'shatiladi (qurilma limiti band qolmaydi).
6. Ijro: navbatda offline trek `zornavo-offline:<trackId>` belgisi bilan turadi; shifrsiz nusxa faqat trek ijro
   oynasiga kirganda ochiladi (quyidagi bo'lim). Muddat o'tgan bo'lsa — `OFFLINE_LICENSE_EXPIRED`, onlayn stream'ga qaytadi.
7. Ilova ochilganda `POST /downloads/validate`: `valid` — muddat yangilanadi, `revoked`/javobda yo'q — fayl o'chiriladi.

### Offline ijro: native shifr ochish (W37) va JS fallback

Batafsil (format, loopback server, EAS build, qurilma tekshiruv ro'yxati): **`docs/MOBILE-NATIVE.md`**.

- Fayl formati **ZDL2** — chunk'li AES-256-GCM (64 KiB chunk, har biri alohida autentifikatsiya, tasodifiy kirish),
  JS etaloni `modules/zornavo-offline/src/zdl.ts`, umumiy test vektorlari `modules/zornavo-offline/test-vectors/`
  (JS + Kotlin + Swift bir xil vektorlardan o'tadi). Eski v1 fayllar o'qiladi va birinchi native ijroda ZDL2 ga o'tadi.
- **Native modul bor** (dev client / EAS build): `ZornavoOffline` (Kotlin + Swift) 127.0.0.1 da tasodifiy portli
  loopback HTTP server ochadi; pleyer `http://127.0.0.1:<port>/<token>/<handle>.m4a` ni o'ynaydi, server so'ralgan
  `Range` ni xotirada ochadi. **Shifrsiz nusxa diskka yozilmaydi.** Litsenziya muddati native serverda ham (410).
- **Fallback** (Expo Go / native modul yo'q): W21 dagi vaqtinchalik shifrsiz nusxa — shaxsiy kesh papkasi
  (`offline-tmp/`), tasodifiy 128-bit nom, faqat joriy + keyingi trek, fonda/to'xtaganda o'chiriladi,
  ishga tushishda `purgeTemp`. Qolgan xavf (faqat fallback'da): ijro paytida 1–2 shifrsiz `.m4a` ilova keshida.
- Litsenziya: server muddati (`offline_license_days`) + onlayn qayta tekshiruv oralig'i (`offline_recheck_days`,
  standart 7 kun, admin sozlamasi) + qurilma soati orqaga surilishini aniqlash. Muddatning yarmida ilova oldinga
  chiqqanda / tarmoq qaytganda `POST /downloads/validate` fon rejimida chaqiriladi.

**Nega lokal HLS emas, M4A.** react-native-track-player 4.x iOS'da AVAssetResourceLoader hook bermaydi: lokal
shifrlangan HLS uchun kalitni `file://` orqali berish kerak bo'lardi (kontent kaliti diskda shifrsiz) yoki alohida native
modul. Android'da ExoPlayer lokal HLS'ni o'ynaydi, lekin ikki platformada ikki xil yo'l bo'lardi. Xom ADTS (`.aac`)
KotlinAudio standart sozlamasida seek qilinmaydi. MP4 ikkala pleyerda progressiv fayl sifatida seek/davomiylik bilan
ishlaydi (ffprobe/ffmpeg bilan tekshirilgan). Narxi: yuklab olishda bir martalik JS ishlov (AES-CBC + demux,
trek uchun bir necha soniya). Ijroda shifr native loopback serverda xotirada ochiladi (yuqoridagi bo'lim).
Cheklovlar: faqat AES-128 (SAMPLE-AES va `EXT-X-BYTERANGE` — `UNSUPPORTED_FORMAT`/`PLAYLIST_INVALID`), MPEG-TS
segmentlar (worker aynan shunday chiqaradi).
- Turnstile: OTP so'rovi `CAPTCHA_REQUIRED` qaytarsa `(auth)/captcha` ochiladi — WebView faqat
  `challenges.cloudflare.com` ga ruxsat beradi, CSP bilan; token `X-Captcha-Token` sarlavhasida yuboriladi.
- Produksiyada `console.log/info/debug` o'chiriladi; telefon raqamlar loglarda maskalanadi.

## Ekran o'lchamlari, yo'nalish, katta shrift

- **Yo'nalish:** telefon — faqat portret, planshet (eng qisqa tomoni ≥ 600 dp: iPad, Android `sw600dp+`, ochilgan foldable)
  — erkin aylanadi; expo-video klipi to'liq ekranda telefonda ham aylanadi. Info.plist/manifest barcha yo'nalishlarni
  e'lon qiladi (iPad Split View talabi), qulf runtime'da: `src/lib/orientation.ts` (`expo-screen-orientation`). Sabab —
  `docs/DECISIONS.md`.
- **O'lchamlar:** faqat `useWindowDimensions()` (aylantirish, Split View, foldable'da yangilanadi), `Dimensions.get`
  modul yuklanishida ishlatilmaydi. Sof hisoblar `src/lib/responsive.ts` da (panjara ustunlari, planshet chegarasi).
- **Planshet:** ro'yxat/matnli ekranlar `contentColumn` (`theme`) bilan markaziy ustunda, `layout.maxContentWidth`
  (720) dan cho'zilmaydi; qidiruv/janr panjarasi 1000 dp gacha, 3–4 ustun.
- **Xavfsiz hudud:** har ekran `useSafeAreaInsets()` (yoki `StackScreen`/`DetailLayout`/`AuthScaffold`/`AccountScreen`);
  pastki panel va sheet'lar `insets.bottom` ni qo'shadi (Android edge-to-edge, iOS home indicator).
- **Klaviatura:** `KeyboardAvoidingView` ikkala platformada `padding` (SDK 54+ Android edge-to-edge'da oyna
  qisqarmaydi); kirish ekranlarida fokusdagi maydon avtomatik ko'rinadigan joyga suriladi (`useRevealFocusedInput`).
- **Sheet'lar:** `BottomSheet` tarkibi standart holatda ScrollView ichida (ekranning 88% dan oshsa ham pastki tugmalar
  bosiladi); o'z ScrollView'i bor tarkib `scrollable={false}` beradi.
- **Katta shrift:** `Text` variantlari `maxFontSizeMultiplier` bilan cheklangan; belgilangan balandlikdagi tab bar
  (56 dp) va mini pleyer (64 dp) fontScale 2.0 da ham kesilmasligi testda tekshiriladi (`__tests__/responsive.test.ts`).
- **Tekshiruv:** Expo web + Playwright mobil emulyatsiya (320×568 … 1194×834, CDP safe-area simulyatsiyasi). Veb
  native'ni taxminan aks ettiradi — Dynamic Island, Android gesture navigatsiyasi, foldable va haqiqiy klaviatura
  qurilmada tekshiriladi.

## UX tafsilotlari

Mini player (chapga/o'ngga surish — trek almashtirish, yuqoriga — ochish), to'liq pleyer (pastga surib yopish,
muqova rangidan dinamik fon, uzun nomlar uchun marquee, sinxron matn), trek qatori (o'ngga surish — navbatga,
uzoq bosish — amallar menyusi + haptik), optimistik like/follow + "Bekor qilish" toast, skeletonlar, offline banner,
xato/bo'sh holatlar, OTP avtoto'ldirish (iOS `oneTimeCode`, Android `sms-otp`) va avto-yuborish,
reduce-motion hurmat qilinadi, barcha ikonka tugmalarida a11y label va ≥44pt bosish maydoni.
