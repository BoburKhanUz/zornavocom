# Mobil ilova: local native modullar (W37)

`apps/mobile/modules/` dagi uchta local Expo modul (Expo Modules API, Kotlin + Swift) va
`apps/mobile/plugins/with-zornavo-native.js` config plugin. Har bir modulning JS o'rami
`requireOptionalNativeModule` bilan yuklanadi: Expo Go, web preview va jest'da modul `null` bo'ladi va ilova
JS fallback'ga o'tadi (hech narsa qulamaydi).

| Modul | Platforma | Nima qiladi | JS fallback |
| --- | --- | --- | --- |
| `zornavo-offline` | iOS + Android | Shifrlangan offline fayllarni (ZDL2) loopback HTTP server orqali xotirada ochib ijro etadi | Vaqtinchalik shifrsiz nusxa ilova keshida (W21 cheklovlari) |
| `zornavo-ringtone` | Android | Ringtonni MediaStore'ga yozadi va `RingtoneManager` bilan o'rnatadi (WRITE_SETTINGS oqimi) | Fayl ulashish + yo'riqnoma; iOS'da GarageBand yo'riqnomasi + M4R ulashish |
| `zornavo-audio-fx` | Android | 5 polosali ekvalayzer (`android.media.audiofx.Equalizer`) RNTP ExoPlayer sessiyasida | EQ "mavjud emas" (sozlamada izoh) |

Crossfade native modul talab qilmaydi — RNTP `setVolume` bilan JS'da (`src/player/crossfade.ts`, `engine.native.ts`).

## Nima kompilyatsiya qilingan / sinalgan, nima faqat yozilgan

Bu muhitda Android SDK, NDK va Xcode yo'q, shuning uchun to'liq ilova yig'ilmagan. Holat:

| Qism | Holat |
| --- | --- |
| JS etalon (`zdl.ts`, Range parser), store/litsenziya mantiqi, rington oqimi, EQ moslash, crossfade, config plugin | jest bilan sinalgan |
| Kotlin: `ZdlCipher.kt`, `HttpRange.kt`, `LoopbackServer.kt` (offline), `RingtoneTargets.kt`, `PlayerSessionLocator.kt` + `EqMapping` | **kotlinc 2.1.20 bilan JVM'da kompilyatsiya qilingan, JUnit testlari o'tgan** (haqiqiy TCP orqali loopback server testi bilan) |
| Kotlin Expo glue (`*Module.kt`) — MediaStore, RingtoneManager, Equalizer, `Settings.System` | faqat yozilgan; expo-modules-core 58.2.3 manbasidagi API imzolari bo'yicha tekshirilgan, Android SDK'siz kompilyatsiya qilinmagan |
| Swift: `ZdlCipher.swift`, `HttpRange.swift`, `LoopbackServer.swift`, `ZornavoOfflineModule.swift`, XCTest'lar | faqat yozilgan (Swift kompilyatori yo'q); ExpoModulesCore 58 DSL imzolari manbadan tekshirilgan |
| `expo prebuild --no-install --clean` | o'tgan: plugin `zornavo_network_security_config.xml`, manifest ruxsatlari va ATS kalitini yozadi |
| `expo-modules-autolinking resolve` | uchala modul topiladi (Android klassifikatorlari, iOS pod `ZornavoOffline`) |

## 1. Offline: native shifr ochish

### Format — ZDL2 (chunk'li AES-256-GCM)

Pleyer ixtiyoriy bayt oralig'ini so'raydi (seek, MP4 `moov`), shuning uchun fayl chunk'larga bo'lingan va har biri
alohida GCM bilan muhrlangan: tasodifiy kirish + har bir chunk autentifikatsiyasi (AES-CTR tasodifiy kirish beradi,
lekin butunlikni tekshirmaydi — shuning uchun tanlanmadi).

```
header (32 B): "ZDL2" | 0x02 | 0 0 0 | chunkSize u32 BE | plainLength u64 BE | noncePrefix (8) | 0 0 0 0
chunk i:       ciphertext(min(chunkSize, rest)) || tag(16)     offset = 32 + i*(chunkSize+16)
nonce_i      = noncePrefix || u32BE(i)
AAD_i        = utf8(trackId) || 0x00 || header(32) || u32BE(i)
fayl uzunligi = 32 + plainLength + 16*chunkCount  (qisqartirish aniqlanadi)
```

- Kalit: qurilmaga xos 256-bit kalit (`expo-secure-store`, Keychain/Keystore `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`,
  Android backup o'chirilgan) — boshqa qurilmaga ko'chirilgan fayl ochilmaydi. Kontent (HLS AES-128) kaliti faqat
  yuklab olishda API'dan (`GET /media/keys/:id`, bearer + `X-Device-Id`, faqat litsenziya `active` va `keyIds` ichida)
  olinadi va diskka yozilmaydi.
- AAD trek ID'si, sarlavha va chunk raqamini bog'laydi: fayllarni/chunk'larni almashtirish, sarlavhani o'zgartirish
  rad etiladi.
- Test vektorlari: `modules/zornavo-offline/test-vectors/zdl2-vectors.json` (generator `build.ts`; JS testi fayl
  generator bilan mosligini tekshiradi). Kotlin (`android/src/test`) va Swift (`ios/Tests`) testlari aynan shu faylni
  o'qiydi: to'liq ochish, har bir Range, salbiy holatlar (bayt almashtirilgan, teg buzilgan, sarlavha, nonce,
  qisqartirilgan, boshqa trek, boshqa kalit, v1 fayl) va Range sarlavhasi tahlili.
- Eski (v1: butun faylga bitta GCM) fayllar o'qiladi; native ijroda birinchi ochilishda xotirada ZDL2 ga o'tkaziladi.

### Nega loopback server (custom DataSource / resource loader emas)

- **Android:** react-native-track-player 4.1.2 → KotlinAudio 2.1.0 `BaseAudioPlayer.getMediaSource` DataSource'ni
  URL sxemasiga qarab o'zi tanlaydi (`http` → `DefaultHttpDataSource`, `file/content` → `DefaultDataSource`). Maxsus
  `DataSource.Factory` berish uchun maven'dan keladigan KotlinAudio'ni fork qilish kerak — patch-package bunga yetmaydi.
  (`content://` + `StorageManager.openProxyFileDescriptor` varianti ko'rib chiqildi: API 26+, appfuse orqali; ikki
  platformada ikki xil yo'l bo'lgani uchun tanlanmadi.)
- **iOS:** SwiftAudioEx `AVURLAsset` ni o'zi yaratadi va `resourceLoader` delegatini o'rnatishga yo'l bermaydi.
- Shuning uchun ikkala platformada bir xil protokolli **loopback HTTP server** modul ichida:
  - faqat `127.0.0.1` ga bog'lanadi (Android `ServerSocket(127.0.0.1:0)`, iOS BSD `bind(127.0.0.1)` —
    Network.framework `NWListener` da manzilni loopback bilan qat'iy cheklash ishonchli emas);
  - URL `http://127.0.0.1:<random port>/<sessionToken>/<handle>.m4a` — token (128 bit, har server ishga tushishida yangi)
    va handle (128 bit, har trek ochilishida yangi) doimiy vaqtda solishtiriladi → port topilgan taqdirda ham boshqa
    ilova faylni ola olmaydi;
  - `GET`/`HEAD`, bitta `Range: bytes=` (200/206/416), `Content-Type: audio/mp4`, `Cache-Control: no-store`,
    `Connection: close`, sarlavhalar ≤ 8 KiB, ≤ 8 parallel ulanish, 15 s timeout;
  - faqat kerakli chunk'lar xotirada ochiladi; oxirgi chunk keshi va kalit nusxasi yopilganda nol bilan tozalanadi;
  - litsenziya: `register(..., expiresAtMs)` — muddat o'tgach server **410 Gone** qaytaradi va handle'ni o'chiradi
    (fonda uzoq ijroda ham). JS tomoni muddatni server muddati va onlayn qayta tekshiruv oralig'ining kichigi qilib beradi.
- Pleyer keshi: RNTP `setupPlayer` ga `maxCacheSize` **berilmaydi** — aks holda KotlinAudio `CacheDataSource` ochilgan
  baytlarni diskka keshlaydi. `src/player/engine.native.ts` da shunday qoldiring.
- Ochiq matnli trafik: produksiyada `usesCleartextTraffic=false`. Plugin `network_security_config` bilan http'ni FAQAT
  `127.0.0.1`/`localhost` uchun ochadi (dev/preview'da lokal API uchun hammasi). iOS: `NSAllowsLocalNetworking=true`,
  `NSAllowsArbitraryLoads=false`.

### Litsenziya: muddat, bekor qilish, onlayn qayta tekshiruv

- `licenseExpiresAt` (server, `offline_license_days`) — o'tgach `OFFLINE_LICENSE_EXPIRED`.
- **`offline_recheck_days`** (yangi ochiq sozlama, standart 7, 1..90; admin → Sozlamalar) — oxirgi muvaffaqiyatli
  `POST /downloads/validate` dan shuncha kun o'tsa ijro to'xtaydi (`OFFLINE_RECHECK_REQUIRED`). Muddatning yarmida
  ilova oldinga chiqqanda yoki tarmoq qaytganda tekshiruv fon rejimida chaqiriladi (`src/features/offlineLicense.ts`).
  `revoked` (obuna tugagan, qurilma bloklangan, trek olib tashlangan) — fayl o'chiriladi.
- Soat orqaga surilsa (kuzatilgan eng katta vaqtdan > 10 daqiqa oldin) — onlayn tekshiruvgacha ijro yo'q.

## 2. Android: "Rington qilib o'rnatish"

`RingtoneSheet` → **Telefonga o'rnatish** (qo'ng'iroq / bildirishnoma / budilnik):

1. W29 rington yuklab olish endpoint'i (`api.ringtones.download`, mp3 yoki ogg; m4r Android'da ishlatilmaydi) → fayl ilova keshiga.
2. Android 7–9: `WRITE_EXTERNAL_STORAGE` (`maxSdkVersion=28`) so'raladi, fayl `Ringtones|Notifications|Alarms/Zornavo/`
   ga + MediaStore yozuvi. Android 10+: scoped storage — `MediaStore.Audio` ga `RELATIVE_PATH` va `IS_PENDING` bilan,
   ruxsatsiz.
3. `Settings.System.canWrite` yo'q bo'lsa — tushuntirish dialogi → `Settings.ACTION_MANAGE_WRITE_SETTINGS`
   (`package:` URI) → ilova oldinga qaytguncha kutiladi → qayta tekshiriladi.
4. `RingtoneManager.setActualDefaultRingtoneUri(TYPE_RINGTONE|TYPE_NOTIFICATION|TYPE_ALARM)`.
   Ruxsat berilmasa ham fayl tizim ro'yxatida qoladi ("Sozlamalar → Tovush" dan tanlash mumkin).

iOS: ilovalar rington o'rnata olmaydi — **iPhone'da rington qilish** tugmasi GarageBand yo'riqnomasini ko'rsatadi va
M4R ni ulashish oynasida beradi.

## 3. Ekvalayzer va crossfade

- Presetlar va crossfade oralig'i `packages/shared/src/contracts/audio-effects.ts` da (web W22 bilan bir xil;
  `apps/web/src/lib/audio/dsp.test.ts` tengligini tekshiradi). Mobil: **Profil → Audio effektlar**.
- **Android EQ:** RNTP audio session ID'ni JS'ga bermaydi. `PlayerSessionLocator` refleksiya bilan
  `TrackPlayerModule.musicService.player.exoPlayer.getAudioSessionId()` ni o'qiydi (patch-package kerak emas:
  `exoPlayer` KotlinAudio ichida, maven artefakt). Topilmasa — EQ "mavjud emas", ilova ishlayveradi. Polosa
  chastotalari qurilmadan o'qiladi, preset log-chastota bo'yicha moslanadi (JS `levelsForDevice` = Kotlin `EqMapping`).
  Sessiya har ijro boshlanishida / trek almashganda qayta tekshiriladi.
- **iOS EQ: mavjud emas.** RNTP iOS'da AVPlayer ishlatadi; `AVAudioUnitEQ` uchun AVAudioEngine zanjiri kerak
  (MTAudioProcessingTap ham `AVPlayerItem` ga kirishni talab qiladi — RNTP fork'isiz imkonsiz). Sozlamada izoh bilan
  o'chirilgan (feature detection, `features/audioFx.ts`).
- **Crossfade:** RNTP bitta pleyer — ikki pleyerli ustma-ust o'tish imkonsiz. Amalga oshirilgani: trek oxirgi N
  soniyasida teng quvvatli egri bilan ovozni pasaytirish va **avtomatik** o'tishdan keyin yangi trek boshida
  ko'tarish (qo'lda o'tish/seek'da fade-in yo'q). Normallashtirish balandligi bilan ko'paytiriladi. RNTP o'zi
  uzilishsiz (gapless) navbat o'tishini beradi. Web preview'da (HTMLAudio) crossfade o'chirilgan.

## EAS build profillari

Native modullar dev client / store build talab qiladi (Expo Go'da fallback ishlaydi):

**Serverga ulanadigan APK (EAS'siz, GitHub Actions):** `apps/mobile/server-apk.json` dagi manzillarni tekshiring, `build`
raqamini oshirib push qiling — "Android APK (server)" ishi yig'adi. "Android APK" ishi esa **demo** fayl beradi
(soxta qo'shiqlar, serverga ulanmaydi). Imzo Secrets'i va ommaviy ID'lar ro'yxati —
`.github/workflows/android-server-apk.yml` boshida. Secrets bo'lmasa fayl faqat sinash uchun (`.preview` paketi).

```bash
cd apps/mobile
eas build --profile development --platform android   # dev client (mocks)
eas build --profile development --platform ios       # Apple hisob kerak
eas build --profile preview --platform android       # APK, staging API — qurilma testlari uchun asosiy profil
eas build --profile production --platform all        # store (APP_ENV=production: http faqat 127.0.0.1 uchun)
```

`eas.json` o'zgarmagan — local modullar autolinking bilan avtomatik qo'shiladi. Lokal: `npx expo prebuild --clean`
→ `npx expo run:android|ios`. Native unit testlar:

```bash
# Android (Android Studio / SDK bilan)
cd apps/mobile/android && ./gradlew :zornavo-offline:testDebugUnitTest :zornavo-ringtone:testDebugUnitTest :zornavo-audio-fx:testDebugUnitTest
# iOS: Podfile'da test spec'ni yoqing (pod 'ZornavoOffline', :path => '../modules/zornavo-offline/ios', :testspecs => ['Tests'])
#      va Xcode → Product → Test (ZornavoOffline-Unit-Tests). Test xosti ATS: NSAllowsLocalNetworking.
```

## Qurilmada tekshiruv ro'yxati

Har bir reliz oldidan (preview APK + TestFlight), kamida bitta Android 9, bitta Android 13+ va bitta iOS 17+ qurilmada:

**Offline (iOS + Android)**
- [ ] Premium hisob → trek yuklab olish → samolyot rejimi → ijro boshlanadi, seek (boshi/o'rtasi/oxiri) ishlaydi.
- [ ] Ijro paytida ilova konteynerida shifrsiz fayl yo'q: Android `adb shell run-as com.zornavo.app.preview ls -R cache files`
      (faqat `offline/*.zdl`, `offline-tmp/` bo'sh yoki yo'q); iOS — Xcode → Devices → Download Container.
- [ ] `adb shell netstat -ltn` / `lsof -i`: server faqat `127.0.0.1:<port>` da tinglaydi.
- [ ] Boshqa ilovadan/`curl` bilan tokensiz yoki boshqa handle bilan so'rov — 403/404.
- [ ] Fonda ijro 30+ daqiqa, lock screen'dan keyingi/oldingi offline trek, Bluetooth quloqchin.
- [ ] Ilova fonda pauzada 10+ daqiqa (iOS suspend) → davom ettirish ishlaydi (server qayta ishga tushadi).
- [ ] Admin: `offline_recheck_days=1` → qurilma soatini +2 kun → offline ijro to'xtaydi; tarmoq yoqilganda qayta ishlaydi.
- [ ] Soatni orqaga surish → `OFFLINE_RECHECK_REQUIRED`; onlayn tekshiruvdan keyin tiklanadi.
- [ ] Obunani bekor qilish / qurilmani bloklash → keyingi tekshiruvda fayllar o'chiriladi.
- [ ] W21 davrida yuklab olingan (v1) trek → birinchi ijroda ZDL2 ga o'tadi, keyin ham ijro etiladi.
- [ ] Produksiya build'ida oddiy `http://` API so'rovi bloklanadi (cleartext faqat loopback).

**Rington (Android)**
- [ ] Android 13+: Qo'ng'iroq → WRITE_SETTINGS dialogi → ruxsat → qaytish → "Qo'ng'iroq ohangi o'rnatildi"; Sozlamalar → Tovushda tanlangan.
- [ ] Ruxsat bermasdan qaytish → "Ringtonlar ro'yxatiga qo'shildi", fayl Ringtones/Zornavo da.
- [ ] Bildirishnoma va budilnik turlari; bir xil ringtonni qayta o'rnatish — dublikat yaratmaydi.
- [ ] Android 9: xotira ruxsati so'raladi; rad etilsa xato toast.
- [ ] iOS: "iPhone'da rington qilish" → yo'riqnoma → M4R ulashish oynasi → GarageBand'da ochiladi.

**EQ / crossfade**
- [ ] Android: Audio effektlar → har bir preset eshitiladi (Bas/Yuqori chastotalar farqi aniq), "Oddiy" — o'chadi.
- [ ] Android: pleyer qayta yaratilganda (chiqish/kirish, navbat tozalash) EQ qayta qo'llanadi.
- [ ] iOS: EQ bo'limida "mavjud emas" izohi, presetlar faol emas.
- [ ] Crossfade 6 s: avtomatik o'tishda silliq pasayish/ko'tarilish; qo'lda o'tishda to'liq ovoz bilan boshlanadi;
      fonda (lock screen) ham ishlaydi; normallashtirish yoqilganda baland trek pasaytirilgan holda qoladi.
- [ ] RNTP yoki KotlinAudio versiyasi yangilanganda: EQ ishlashini qayta tekshiring (refleksiya yo'li).
