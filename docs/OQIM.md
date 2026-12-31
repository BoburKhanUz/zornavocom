# Oqim — shaxsiy cheksiz oqim ("Mening to'lqinim")

Bosh sahifadagi markaziy oltin tugma: bir bosishda foydalanuvchiga moslashgan cheksiz trek oqimi boshlanadi.
Kod identifikatori — `oqim`. Ko'rinadigan nom faqat i18n kalitlarida (`oqim.title`): uz-Latn "Mening to'lqinim"
(qisqa: "To'lqinim"), uz-Cyrl "Менинг тўлқиним", ru "Моя волна" (egasi qarori, 2026-12-24), en "Mening To'lqinim".
Sarlavha ostidagi matn har tilga tarjima qilinadi. Vizual uslub o'zimizniki — "Kayfiyat osmoni"
(pastdagi bo'lim).

## Kod joylashuvi

| Qatlam | Fayllar |
| --- | --- |
| Kontrakt | `packages/shared/src/contracts/oqim.ts` (sxemalar, enumlar, `OQIM_ENDPOINTS`, `oqim_config` sxemasi va standarti) |
| API | `apps/api/src/recommendations/oqim/` — `oqim.service.ts` (sessiya, nomzodlar), `oqim-ranking.ts` (sof funksiyalar), `dislikes.service.ts`, `oqim-access.service.ts`, `oqim-tags.service.ts`, `oqim.controller.ts` |
| Worker | `apps/worker/src/media/audio-features.ts` (DSP), `media.processor.ts` (`audio-features.extract` / `audio-features.backfill`) |
| Web | `apps/web/src/components/oqim/*`, `apps/web/src/lib/api/oqim.ts`, mock: `lib/api/mock/oqim.ts` |
| Mobil | `apps/mobile/src/oqim/*` (alohida i18n nomlar maydoni `oqim`), mock: `src/oqim/mock.ts` |
| Admin | Sozlamalar → "Mening to'lqinim" bo'limi (`components/oqim/oqim-settings.tsx`), Katalog → treklar → "Oqim teglari" (`track-tags-dialog.tsx`) |
| Studio | Reliz wizard trek qadami: ixtiyoriy kayfiyat/mashg'ulot chiplari (har biri ≤ 3), `GET /studio/moods` |

## Vizual: "Kayfiyat osmoni"

Bosh sahifaning to'liq kenglikdagi qahramon bloki — tirik "ipak osmon": mashg'ulot palitrasidagi yumshoq nur va
to'lqinlar, markazda oltin "Tinglash" tugmasi, pastda bir bosishda tanlanadigan shisha mashg'ulot chiplari va
"Sozlash" (Premium qulfi `oqimCanTune` ga bo'ysunadi). Ijroda — shisha karta (muqova, trek, yoqmadi / pauza /
keyingi / kamroq, daraja indikatori); pauzada osmon xiralashadi.

- **Palitralar** — `packages/brand/src/oqim-sky.ts` (`oqimSky`: `default` + 7 mashg'ulot; `glow/wave/accent/base`).
  Nomlar i18n `oqim.palette.*`. Palitra almashishi ~800 ms (eksponensial yaqinlashish, τ = 0.28 s).
- **Web** — `components/oqim/sky/`: `sky-renderer.ts` (xom WebGL1 fragment sheyderi, domen-burilgan fbm, don,
  tonemap), `oqim-sky.tsx` (rAF sikl; WebGL yo'q / kontekst yo'qolsa — CSS radial-gradient; "Harakatni
  kamaytirish" — bitta statik kadr; IntersectionObserver + `visibilitychange` — ekrandan tashqarida/yashirin
  tabda chizilmaydi; DPR ≤ 2, ichki o'lcham 0.5×, ≤ 1600×1000).
- **Audio-reaktivlik (web)** — pleyer dvigateli `requestAnalyser()` orqali `AnalyserNode` (fftSize 128)
  ni oxirgi EQ filtridan **parallel** ulaydi: u audio yo'lida emas, shuning uchun crossfade, loudness
  normallashtirish va EQ o'zgarmaydi. Grafik faqat oqim ijro etilganda yaratiladi; spektr bo'lmasa — sintetik.
- **Muqova rangi (web)** — `sky/cover-palette.ts`: muqova 24×24 kanvasga `crossOrigin="anonymous"` bilan
  chiziladi, `dominantColors()` (brand) to'yingan ranglarni ajratadi va palitraga 45 % aralashtiriladi (glow
  doim oltinga tortiladi). Muqovalar bizning CDN'dan — CDN `Access-Control-Allow-Origin` qaytarishi kerak;
  aks holda kanvas "tainted" bo'ladi va mashg'ulot palitrasi ishlatiladi (xato emas).
- **Kontrast** — matn ostida radial parda, uning qalinligi palitra yorqinligiga qarab (`scrimAlpha`);
  barcha 8 palitrada 1440 va 390 kenglikda AA (≥ 4.5:1, katta sarlavha ≥ 3:1) o'lchangan.
- **Mobil** — `src/oqim/OqimSky.tsx`: Skia/SVG qo'shilmagan; `expo-linear-gradient` qatlamlari reanimated bilan
  sekin suzadi, ijroda tezlashadi va nur "nafas oladi", pauzada xiralashadi; palitra almashishi — 800 ms
  cross-fade; "Harakatni kamaytirish" — statik. Mobil pleyer spektr bermaydi, shuning uchun harakat holatga
  bog'liq; muqova rangi `getCoverColor` dan (piksel tahlili yo'q).
- **Sozlash paneli** — jonli "Natijaviy kayfiyat" ko'rinishi (o'sha osmon), rangli mashg'ulot plitkalari,
  ikonkali kartalar.

## Shaxsiy tavsiyalar o'chirilganda

`users.preferences.personalizedRecommendations = false` (`PATCH /me`; web: Maxfiylik sahifasi, mobil: Maxfiylik ekrani).
Tekshiruv **serverda**, har so'rovda (keshdan oldin), shuning uchun ochiq sessiya ham darhol bo'ysunadi:

| Joy | O'chiq bo'lganda |
| --- | --- |
| `/me/recommendations` | `personalized: false`, `forYou` va `becauseYouListened` bo'sh; `newFromFollowed` qoladi (obuna — foydalanuvchining o'z tanlovi) |
| Bosh sahifa `recommendations` bo'limi | chiqmaydi |
| Haftalik tanlov | tarix asosidagi treklar darhol o'chiriladi, worker yaratmaydi; ochilsa — ommabop treklardan (`metadata.personalized=false`) |
| To'lqin (`/oqim`) | tarix, layk, obuna va sessiya fikr-mulohazasi o'qilmaydi va yozilmaydi; tanlangan sozlama, urug', ommabop va tasodifiy treklar |
| Doimiy "yoqmadi" | ishlaydi — bu aniq taqiq |
| Chart va co-occurrence | tinglash umumlashtirilgan hisobda qoladi (sahifada yozilgan) |

Ommaviy tushuntirish: `/how-recommendations-work` (`recsInfo` matnlari, 4 til). Signal yoki manba o'zgarsa — shu
sahifa matni ham yangilanadi.

## Endpointlar

| Metod | Yo'l | Huquq | Limit |
| --- | --- | --- | --- |
| GET | `/oqim/preferences` | kirgan foydalanuvchi | — |
| PUT | `/oqim/preferences` | standart bo'lmagan sozlama → `oqimCanTune` | 30/daq |
| POST | `/oqim/start` | `oqimCanPlay`; standart bo'lmagan sozlama → `oqimCanTune`; urug' (trek/artist/albom) — ko'pi bilan bittasi | 20/daq |
| POST | `/radio` | kirgan foydalanuvchi — bepul "To'lqin" dvigateli (`seedType: track \| artist \| album`) | 30/daq |
| GET | `/oqim/:sid/next` | `oqimCanPlay`, sessiya egasi | 60/daq |
| POST | `/oqim/:sid/feedback` | like/skip/complete → `oqimCanPlay`; dislike/less_like_this → `oqimCanTune` | 120/daq |
| GET | `/me/dislikes` | o'zi | — |
| PUT | `/me/dislikes/:trackId` | `oqimCanTune` (menyudan "Yoqmadi") | 60/daq |
| DELETE | `/me/dislikes/:trackId` | o'zi (bekor qilish har doim mumkin) | 60/daq |
| GET/PUT | `/admin/oqim/tracks/:id/tags` | `catalog.read` / `catalog.write` (+ audit `catalog.track.oqim_tags`) | — |
| POST | `/admin/oqim/audio-features/backfill` | `ops.manage` (+ audit) | 3/daq |
| GET | `/studio/moods` | studio (MFA guard) | — |

Sessiya Redis'da saqlanadi va faqat o'z egasiga tegishli. Boshqa foydalanuvchining `sid`i yuborilsa
`404 OQIM_NOT_FOUND` qaytadi. Sessiyada bo'lmagan trekka signal yuborilsa `404 OQIM_TRACK_NOT_IN_SESSION`.
Huquq yetmasa `403 PREMIUM_REQUIRED`. Tinglash hodisalari (`POST /plays`) `source: 'oqim'` bilan yoziladi
(`PlaySource.oqim`).

## Kirish rejimi (Premium)

`oqim_access` sozlamasi (admin tahrirlaydi, standart qiymat — `premium`):

- `premium` — oqim (boshlash, sozlash, "Yoqmadi"/"Kamroq") faqat Premium foydalanuvchiga. Bepul foydalanuvchi
  "To'lqin"ni baribir boshlay oladi — u bepul radio dvigatelida ishlaydi (pastdagi "Kirish nuqtalari va marshrut").
- `tuning_premium` — bepul foydalanuvchi standart oqimni (reklama va skip limiti bilan) tinglay oladi. Sozlash,
  "Yoqmadi" va "Bu oqimda kamroq" esa Premium.
- `all` — hammaga ochiq.

`all_free_mode` yoqilganda `EntitlementService.isPremium` hamma uchun `true` qaytaradi, ya'ni amalda `all`
rejimi ishlaydi. Huquqlar `GET /player/entitlements` javobida keladi (`oqimCanPlay`, `oqimCanTune`;
`oqimCapabilities()`). Server ularni har bir endpointda o'zi tekshiradi.

**Standart qiymat nega `premium`:** shu hujjat va `settings.registry.ts` standartni `premium` deb belgilaydi, shuning
uchun u o'zgartirilmadi. Asosiy (bepul) to'lqin baribir hammaga ochiq — radio dvigatelida; oqimning o'rganadigan
dvigateli va chuqur sozlash — Premium. `tuning_premium` ga o'tish — admin panelda bitta sozlama (kod o'zgarmaydi).

Klientlarda:
- bosh sahifa hero'si: boshlash huquqi bo'lmasa, qulflangan hero ko'rsatiladi: oltin qulf va "Premium bilan" tugmasi
  `/premium` sahifasiga olib boradi;
- `tuning_premium` rejimida sozlash panelidagi chiplar qulflangan va Premium taklifi ko'rsatiladi;
- paywall'dagi imkoniyatlar ro'yxatida oqim ham bor.

## Kirish nuqtalari va marshrut (yagona "To'lqin")

Ilgari ikkita alohida funksiya bor edi: "Radioni boshlash" (`POST /radio`) va "Shu trekdan to'lqin"
(`POST /oqim/start {seedTrackId}`). Egasi qarori bilan endi bu **bitta funksiya — "To'lqin"**, bir nechta kirish
nuqtasi bilan; alohida "Radioni boshlash" yozuvlari olib tashlandi.

| Kirish nuqtasi | Web | Mobil | Yorliq (`oqim.*`) |
| --- | --- | --- | --- |
| Trek "…" menyusi | `track/track-menu.tsx` | `sheets/TrackActions.tsx` | `fromTrack` "Shu trekdan to'lqin" |
| Trek sahifasi | `views/track-view.tsx` (`WaveButton`) | `app/track/[id].tsx` | `fromTrack` |
| Artist sahifasi | `views/artist-view.tsx` | `app/artist/[id].tsx` | `fromArtist` "Artistdan to'lqin" |
| Albom sahifasi | `views/album-view.tsx` | `app/album/[id].tsx` (yorliqli `WaveChip` sarlavha ostida: amallar qatori 390pt da sig'maydi) | `fromAlbum` "Albomdan to'lqin" |
| To'liq pleyer kartasi | `oqim/wave-from-track.tsx` | `player/WaveFromTrackCard.tsx` | `fromTrack` |

ru tilida yorliqlar «Запустить волну по треку / артисту / альбому», manba — «Волна: {nom}» (funksiya nomi
«Моя волна» — egasi qarori).

**Marshrut** — bitta sof funksiya `waveRoute({ authed, canPlay })` (`packages/shared/src/contracts/oqim.ts`), klient
yadrolari: web `components/oqim/wave.tsx` (`startWave`), mobil `src/oqim/wave.ts` (`createWave`) + `waveRuntime.ts`:

| Holat | Dvigatel | Xatti-harakat |
| --- | --- | --- |
| Mehmon | — | kirish oynasi / ekrani (avvalgidek) |
| `oqimCanPlay` + `oqimCanTune` (Premium, `all`, `all_free_mode`) | oqim | urug' bilan; foydalanuvchi sozlamalari (kayfiyat, mashg'ulot, til, tanishlik) amal qiladi, reaksiyalar darhol ta'sir qiladi |
| `oqimCanPlay`, sozlashsiz (`tuning_premium`, bepul) | oqim | urug' bilan, **standart sozlama** (`waveSettings`); sozlash paneli qulflangan, Premium taklifi |
| oqim huquqi yo'q (`premium`, bepul) | bepul radio (`POST /radio`) | o'sha urug' va o'sha yorliq ("To'lqin: {nom}"), yonida kichik "Premium bilan to'lqin sizni o'rganadi" taklifi (`oqim.waveUpsell`) → `/premium` |

Taklif ikki joyda: boshlanganda toast (xabar — taklifning o'zi, tugma — `oqim.getPremium` "Premium olish"; tor ekranda
ikki uzun matn sig'masligi uchun manba nomi toastda emas, pleyerda "To'lqin: {nom}") va pleyer kartasi ostida (bepul dvigatelda to'lqin ijro etilayotganda
yoki bepul foydalanuvchi kartani ko'rganda). Feature flag `listener.oqim` o'chirilsa ham kirish nuqtalari qoladi —
to'lqin faqat bepul dvigatelda va taklifsiz ishlaydi.

Urug' trek hozir ijro etilayotgan bo'lsa, ikkala dvigatelda ham u to'xtamaydi — keyingi navbat to'lqin bilan
almashtiriladi. Tinglash hodisalari: oqim — `source: 'oqim'`, bepul dvigatel — `source: 'radio'` (mobil radio
ilgari `playSource` bermagani uchun `other` bo'lib ketardi — tuzatildi).

## Sozlamalar (foydalanuvchi)

To'rt guruh bor, har biri ixtiyoriy. Tanlov serverda saqlanadi (`user_oqim_preferences`) va keyingi safar
tiklanadi.

- **Mashg'ulot** (bittasi): `wake_up` Uyg'onish, `commute` Yo'lda, `focus` Ish/O'qish, `workout` Sport,
  `relax` Dam olish, `sleep` Uyqu, `celebration` Bayram/To'y.
- **Tanishlik** (bittasi, standart — `mixed`): `familiar`, `mixed`, `discover`, `popular`.
- **Kayfiyat** (bir nechtasi, OR): `energetic`, `happy`, `calm`, `sad`, `romantic`.
- **Til** (bir nechtasi, OR): `uz`, `ru`, `foreign`, `instrumental` (so'zsiz).

## Algoritm

1. **Nomzodlar** — 7 manbadan olinadi, har biridan `poolPerSource` tagacha:
   - `known`: eng ko'p tinglangan va yoqtirilgan treklar;
   - `top_artists`: foydalanuvchining eng ko'p tinglagan va obuna bo'lgan artistlari;
   - `similar`: o'xshash artistlar (`artistNeighbours`);
   - `neighbours`: birga tinglangan treklar (co-occurrence) — urug'lar va sessiyadagi ijobiy signallar asosida;
   - `new_releases`: oxirgi 45 kun ichida chiqqan treklar;
   - `popular`: mashhur treklar, shu jumladan tanlangan kayfiyat tegi bo'yicha mashhurlari;
   - `explore`: xususiyat oralig'i yoki faoliyat tegi bo'yicha tasodifiy treklar, `TABLESAMPLE`.

   Hammasi `visibleTrackWhere` orqali filtrlanadi (e'lon qilingan, bloklanmagan, mintaqa, 18+). Chiqarib
   tashlanadi: sessiyada ko'rilgan treklar, sessiya istisnolari va doimiy "yoqmadi" ro'yxati
   (`user_track_dislikes`).
2. **Filtr mosligi** (`classify`): har bir faol guruh bo'yicha natija `match`, `miss` yoki `unknown`
   (ma'lumot yo'q) bo'ladi.
   - Mashg'ulot va kayfiyat: `oqim_config.activities/moods` profillari (tempo oralig'i, energiya oralig'i,
     `moodSlugs`), artist/tahririyat teglari (`track_moods`, `track_activities`) va audio xususiyatlari.
     Tempo yarim/ikki baravar xatoga chidamli.
   - Til: `tracks.language` kodlari. Instrumental trek `zxx` kodi yoki `instrumentalHint ≥ instrumentalHintMin`
     bo'yicha aniqlanadi.
   - Tanishlik: manbalar ulushi va `discover` uchun oxirgi `excludeHeardDays` kunda eshitilganlarni chiqarish.
3. **Ball**: `baseScore(manba ulushlari, rank) + adaptationStrength × sessiya og'irliklari − unknownPenalty × unknown + jitter × random`.
4. **Xilma-xillik** (`selectBatch`): bitta to'plamda bitta artistdan `maxPerArtistPerBatch` tadan ko'p emas
   (bu qat'iy qoida). Bir artist ketma-ket ikki marta qo'yilmaydi; boshqa artist qolmagandagina bu qoida
   yumshatiladi.
5. **Yumshatish** (`pickWithRelax`): mos trek `min(limit, minMatches)` tadan kam bo'lsa, filtr guruhlari
   `relaxOrder` tartibida (standart: kayfiyat → mashg'ulot → til → tanishlik) birma-bir bo'shatiladi. Javobdagi
   `relaxed` maydoni klientga "filtrlar yumshatildi" xabarini ko'rsatishni bildiradi. Umuman trek topilmasa,
   klient "mos trek topilmadi" holatini va "Tozalash" tugmasini ko'rsatadi.
6. **Real vaqtda moslashish**: har bir signal (`like`, `complete`, `skip`, erta skip, `dislike`,
   `less_like_this`) artist, janr, kayfiyat va xususiyat-bucket (energiya kvintili, 20 BPM tempo oralig'i)
   og'irliklarini `oqim_config.feedback` koeffitsientlari bo'yicha o'zgartiradi. Og'irliklar Redis hash'ida
   saqlanadi. Har yangilanishda eski og'irliklar `weightDecay` ga ko'paytiriladi va ±10 oralig'ida cheklanadi.
   Erta skip — `positionMs < earlySkipSec`. Bir xil (trek, tur) signali faqat bir marta hisoblanadi.
   `dislike` va `less_like_this` trekni sessiyadan chiqaradi; `dislike` uni doimiy ro'yxatga ham qo'shadi.
7. **Sessiya**: TTL — `sessionTtlHours`. Ko'rilgan treklar 3000 tagacha saqlanadi. Hovuz tugasa, ko'rilganlar
   ro'yxati tozalanadi va oxirgilari qoldiriladi: 50 tagacha, lekin mavjud treklarning yarmidan ko'p emas (yaqinda eshitilganlar takrorlanmasligi uchun).

### Urug'lar: trek, artist, albom (`seedTrackId` | `seedArtistId` | `seedAlbumId`)

`POST /oqim/start` ixtiyoriy urug' qabul qiladi — **ko'pi bilan bittasi** (kontraktda Zod `refine`; ikkitasi —
`400`). Huquq — oddiy start bilan bir xil (`oqimCanPlay`; urug' sozlash hisoblanmaydi). Urug' tinglovchiga
ko'rinishi shart, aks holda `404` (`TRACK_NOT_FOUND` / `ARTIST_NOT_FOUND` / `ALBUM_NOT_FOUND`): yashirin, o'chirilgan,
qoralama, 18+ filtri ostidagi yoki hududda yopiq.

- **Trek** ("Shu trekdan to'lqin"): og'irliklar `oqim_config.seed` bo'yicha — asosiy ijrochi (`artist`, feat. —
  yarmi), `genre`, kayfiyat teglari (`mood`), tempo/energiya bucket'lari (`bucket`). Urug' "ko'rilgan" va "ijobiy"
  ro'yxatga yoziladi: to'plamga qayta kirmaydi, co-occurrence qo'shnilari undan olinadi, unga `complete`/`like`
  signali qabul qilinadi (klient urug'ni joriy trek sifatida davom ettiradi).
- **Artist** ("Artistdan to'lqin"): artist og'irligi `seed.artist`, artistning eng ko'p janri `seed.genre`. Artistning
  5 ta eng mashhur treki — "ijobiy" (co-occurrence urug'lari); ular to'plamga kirishi mumkin. "Top artistlar"
  manbasi artistning mashhur treklari bilan boshlanadi, "o'xshash artistlar" — shu artist qo'shnilari.
- **Albom** ("Albomdan to'lqin"): albom treklari (≤ 50) urug' og'irliklarining **o'rtachasi** (`averageWeights`:
  hamma trekda bor kalit — to'liq, kam uchraydigani — ulushiga mos), janr — eng ko'p uchraydigani, ijrochilar —
  asosiy ijrochilar; albomning 5 ta treki — "ijobiy".

Hamma urug'da: urug' ijrochilari "top artistlar" va "o'xshash artistlar" boshida, urug' janrining mashhur treklari
"mashhurlar" manbasida; keyingi fikr-mulohaza og'irliklarni odatdagidek so'ndiradi; foydalanuvchi sozlamalari
(filtrlar) odatdagidek amal qiladi.

Javobda `seed: { type, id, title }` (va eski klientlar uchun `seedTrackId`) qaytadi; klient manba nomini
"To'lqin: {nom}" deb ko'rsatadi. Bepul dvigatel (radio) ham `track | artist | album` urug'ini qabul qiladi
(`RADIO_SEED_TYPES`; albom — albom treklarining qo'shnilari, ijrochilari va janri).

Doimiy "yoqmadi" ro'yxati radio, "Siz uchun" tavsiyalari, "Chunki siz tingladingiz" va Haftalik kashfiyotdan
ham chiqarib tashlanadi.

### Klient xatti-harakati

- Navbatda 3 yoki undan kam trek qolganda keyingi to'plam avtomatik olinadi (radio bilan bir xil naqsh,
  takrorlarsiz qo'shiladi).
- Passiv signallar pleyer o'tishlaridan yuboriladi: trek oxirigacha eshitilsa — `complete`, qo'lda o'tkazilsa —
  `skip` (pozitsiya bilan). Skip limiti skipni rad etsa signal yuborilmaydi.
- **Qaror: "Yoqmadi" va "Bu oqimda kamroq" odatiy skip hisoblanadi.** Trek o'tkazib yuboriladi va bu bepul
  tarifning skip limitiga qo'shiladi (`?skip=1`). Limit tugagan bo'lsa, trek o'ynashda davom etadi, lekin signal
  baribir saqlanadi. Sabab: aks holda "Yoqmadi" tugmasi skip limitini chetlab o'tish yo'liga aylanardi.
  `tuning_premium` rejimida bu tugmalar baribir Premium uchun, Premium'da esa skip limiti yo'q.
- Reklama navbati odatdagidek ishlaydi: server stream javobidagi `adDue` belgisiga amal qilinadi.
- "Bu oqimda kamroq" faqat oqimda hozir ijro etilayotgan trek uchun (pleyerda va trek menyusida).
  "Yoqmadi" esa istalgan trekning menyusida bor (`PUT /me/dislikes/:id`).

## Sozlanadigan qiymatlar (`settings` jadvali, admin tahrirlaydi)

| Kalit | Mazmuni |
| --- | --- |
| `oqim_access` | `premium` (standart) \| `tuning_premium` \| `all` — ommaviy kalit; to'lqin marshruti shu bo'yicha (`waveRoute`) |
| `oqim_config` | `startBatchSize` 10, `batchSize` 8, `sessionTtlHours` 6, `maxPerArtistPerBatch` 2, `earlySkipSec` 30, `feedback.*` (signal og'irliklari), `seed` (urug' trek og'irliklari: artist 2, janr .8, kayfiyat .6, bucket .6), `weightDecay` .92, `adaptationStrength` 1, `unknownPenalty` .4, `jitter` .15, `familiarity.*` (manba aralashmalari, `excludeHeardDays`), `poolPerSource` 120, `activities.*` / `moods.*` (tempo va energiya oraliqlari, `moodSlugs`), `languages` (til kodlari, `instrumentalHintMin` .7), `relaxOrder`, `minMatches` 3 |
| `audio_features_config` | `analyzeSeconds` 90, `bpmConfidenceMin` 0.3, `backfillBatch` 200 |
| feature flag `listener.oqim` | Web va mobil klientda hero va amallarni yoqadi yoki o'chiradi (o'chiq — to'lqin kirish nuqtalari faqat bepul dvigatelda) |

## Audio xususiyatlari (worker)

**Qachon hisoblanadi:**
- yangi yuklangan audio uchun: `process-asset` (track_audio) yoki `transcode-release` muvaffaqiyatli tugagach
  `audio-features.extract` vazifasi navbatga qo'yiladi (jobId: `audio-features-<trackId>-<assetId>`);
- mavjud treklar uchun `audio-features.backfill`: keyset (`tracks.id`) bo'yicha `backfillBatch` tadan bo'laklab
  ishlaydi va o'zini keyingi bo'lak uchun qayta navbatga qo'yadi. Har kecha 03:30 da ishga tushadi
  (`audio-features-backfill`); admin ham qo'lda ishga tushira oladi, `force` bilan mavjudlarini ham qayta
  hisoblaydi.

**Usul** (`dsp-v1`, og'ir ML ishlatilmaydi):
1. ffmpeg arxivlangan asl fayldan trek o'rtasidagi `analyzeSeconds` soniyalik bo'lakni mono `f32le` PCM'ga,
   11025 Hz chastotada dekodlaydi.
2. Qolgani sof TypeScript DSP:
   - 1024 namunali Hann oynasi, 256 namuna qadam bilan FFT;
   - kadr RMS (dBFS) va ZCR hisoblanadi;
   - log-magnituda spektral oqim (spectral flux) → mahalliy o'rtacha ayiriladi → onset konverti;
   - **tempo**: onset konvertining avtokorrelyatsiyasi 60–200 BPM oralig'ida, 120 BPM atrofida log-gauss prior
     bilan, parabolik interpolyatsiya qilinadi. Ishonch — normallashtirilgan avtokorrelyatsiya (0..1). Ishonch
     0.1 dan past bo'lsa tempo saqlanmaydi. `tracks.bpm` bo'sh bo'lsa va ishonch `bpmConfidenceMin` dan yuqori
     bo'lsa, shu yerga ham yoziladi;
   - **energiya** (0..1): 0.55 × o'rtacha balandlik (−38..−8 dBFS) + 0.3 × onset zichligi + 0.15 × yuqori
     chastota (> 2.5 kHz) ulushi;
   - **dinamik diapazon**: kadr RMS ning p95 − p10 qiymati (−80 dBFS dan past qiymatlar −80 ga tenglashtiriladi);
   - **nutq belgisi**: past energiyali kadrlar ulushi (pauzalar) va ZCR o'zgaruvchanligi;
   - **instrumental belgisi**: "vokal" diapazon (300–3400 Hz) ulushi qanchalik kam modulyatsiyalansa, belgi
     shuncha yuqori;
   - **balandlik (loudness)**: EBU R128 bo'yicha, asset'ning `loudness_lufs` qiymatidan olinadi (bo'lmasa RMS).
3. Natija `track_audio_features` jadvaliga yoziladi (upsert, `asset_id` bilan). Audio qayta yuklansa, yangi
   asset uchun qayta hisoblanadi. Vazifa idempotent.

**Cheklovlar** (bilib qo'yish kerak):
- Tempo taxminiy. Ritmi aniq musiqada yaxshi ishlaydi (sintetik klik testlarida ±3%), lekin yarim yoki
  ikki baravar xato bo'lishi mumkin. Shu sababli oqim filtri tempo oraliqlarida 2× xatoni kechiradi. Rubato,
  maqom, ambient va nutqli treklarda tempo ko'pincha "ishonchsiz" deb topiladi va saqlanmaydi.
- Kayfiyat (valence) audiodan **hisoblanmaydi**. U faqat artist yoki tahririyat teglaridan
  (`track_moods`) va energiya/tempo profillaridan olinadi.
- Instrumental/nutq belgilari zaif evristika. Shuning uchun so'zsiz trek uchun `language = zxx` kodi
  ustuvor hisoblanadi.
- Faqat trek o'rtasidagi bo'lak tahlil qilinadi: intro va outro hisobga olinmaydi.
- Audio xususiyatlari bo'lmagan treklar `unknown` deb hisoblanadi. Ular chiqarib tashlanmaydi, faqat
  `unknownPenalty` jarimasi bilan pastroqqa tushadi.

## Testlar

- API e2e: `apps/api/test/oqim.e2e-spec.ts` (17 ta: auth, IDOR, takrorlarsiz to'plamlar, dislike va erta skip
  moslashuvi, doimiy dislike radio'dan ham chiqarilishi, filtrlar, yumshatish, uchala kirish rejimi va
  `all_free_mode`, admin teglari va backfill, `source: 'oqim'`, trek/artist/albom urug'lari va 404 lar, bepul radio
  fallback (`source: 'radio'`, albom urug'i), `tuning_premium` da urug'li standart oqim). `studio.e2e-spec.ts`: wizard teglari va
  `GET /studio/moods`.
- API unit: `oqim-ranking.spec.ts` (shu jumladan `averageWeights`, `oqimStartSchema` urug' cheklovi, `waveRoute`/`waveSettings`).
- Worker: `audio-features.spec.ts` (sintetik signallar bilan DSP), `test/audio-features.int-spec.ts` (haqiqiy
  ffmpeg, PG/Redis/S3 mock bilan vazifalar zanjiri), `job-contract.spec.ts`.
- Web vitest: `components/oqim/oqim-store.test.ts`, `components/oqim/wave.test.ts` (marshrut), `lib/api/mock/oqim.test.ts`.
  Mobil jest: `src/__tests__/oqim.test.ts` (shu jumladan `createWave`), `social.test.ts` (radio davomi).

## Mock rejim

Web va expo web mock'i `localStorage['zv-oqim-mock']` kalitini o'qiydi: `{ "access": "premium" | "tuning_premium" | "all", "premium": true, "empty": true | "none" }`.
Standart qiymat — `access: 'all'`, ya'ni namoyishda funksiya ochiq. `empty: true` "filtrlar yumshatildi" holatini,
`empty: "none"` esa "mos trek topilmadi" holatini ko'rsatish uchun.
