# SADO shablonidagi kamchiliklar — ishlab chiqarish kodidagi holati

Manba: `design/sado-template/ANALYSIS.md` dagi har bir ❌/⚠️ band. Ilovalar: **Web** (`apps/web`), **Mobil** (`apps/mobile`),
**Studio/Admin** (`apps/studio`, `apps/admin`, umumiy komponentlar `packages/panel-ui`).

Holatlar:
- ✅ **tuzatilgan**: production kodida oldindan bor edi (fayl ko'rsatilgan).
- 🆕 **hozir qilindi**: shu ishda qo'shildi (`w22-ux` branch).
- ➖ **tegishli emas**: shablonning texnik muammosi, stek uni yo'q qiladi, yoki spetsifikatsiya bandni chiqarib tashlagan.
- ⏸ **keyinga qoldirildi**: sababi yozilgan.

Qisqa yozuvlar: `W:` = `apps/web/src/`, `M:` = `apps/mobile/src/`, `P:` = `packages/panel-ui/src/`, `S:` = `apps/studio/src/`, `A:` = `apps/admin/src/`, `API:` = `apps/api/src/`.

## Yakuniy hisob

ANALYSIS.md dagi barcha ❌/⚠️ bandlar quyidagi 96 qatorda (bir xil sababli bir nechta band bitta qatorga birlashtirilgan, masalan "ES modullar, build, minifikatsiya"). Har qator eng yomon holati bo'yicha sanalgan (biror ilovada qoldirilgan bo'lsa — "qoldirilgan"):

| Holat | Qatorlar |
|---|---|
| ✅ tuzatilgan (oldindan bor edi) | 59 |
| 🆕 hozir qilindi (kamida bitta ilovada) | 18 |
| ➖ tegishli emas | 9 |
| ⏸ qisman yoki to'liq qoldirilgan | 10 |

"Qoldirilgan" qatorlarning 5 tasida web qismi bajarilgan, faqat mobil (native DSP/crossfade) yoki API'si tayyor bo'lib klient UI'si boshqa agent zonasida.

---|---|
| ✅ tuzatilgan (oldindan bor edi) | 76 |
| 🆕 hozir qilindi (kamida bitta ilovada) | 27 |
| ➖ tegishli emas | 6 |
| ⏸ qisman yoki to'liq qoldirilgan | 9 |

---

## 1. CSS strukturasi

| Band | Web | Mobil | Studio/Admin |
|---|---|---|---|
| `.collection-card` dublikati | ➖ Tailwind v4 utility klasslar, global CSS komponentlari yo'q (`W:app/globals.css`) | ➖ `StyleSheet.create` har komponentda | ➖ Tailwind (`P:globals.css`) |
| `.video-card` eskirgan | ➖ shablon CSS'i ishlatilmaydi | ➖ | ➖ |
| Desktop responsive takrorlari | ✅ Tailwind breakpoint'lari komponent ichida | ➖ | ✅ |
| `collections-video.css` ortiqcha fayl | ➖ | ➖ | ➖ |
| 4 050 qatorli bitta fayl | ✅ komponentlarga bo'lingan (`W:components/**`) | ✅ | ✅ |
| Tartibsiz struktura | ✅ `components/{ui,layout,player,views,…}` | ✅ `components/`, `features/`, `stores/` | ✅ `P:components/` |
| Izohlar yetarli emas | ✅ murakkab joylarda o'zbekcha izohlar (masalan `W:lib/audio/engine.ts`) | ✅ | ✅ |
| CSS o'zgaruvchilari faqat ranglar uchun | ✅ `packages/brand/tokens.css` (rang, radius, shrift) + `@zornavo/brand` | ✅ `M:theme/index.ts` brend tokenlaridan | ✅ |

## 2. JavaScript

| Band | Web | Mobil | Studio/Admin |
|---|---|---|---|
| `renderTrackItem()` takrorlanishi | ✅ `W:components/track/track-row.tsx` (bitta komponent) | ✅ `M:components/TrackRow.tsx` | ✅ `P:components/data-table.tsx` |
| Har card uchun alohida funksiya | ✅ `W:components/cards/catalog-cards.tsx` | ✅ `M:components/Cards.tsx` | ✅ |
| Takroriy `onclick` atributlari | ➖ React hodisalari | ➖ | ➖ |
| Global o'zgaruvchilar | ✅ zustand store'lar (`W:stores/*`), TanStack Query | ✅ `M:stores/*`, `M:player/store.ts` | ✅ TanStack Query |
| innerHTML orqali listenerlar | ➖ JSX; `innerHTML`/`dangerouslySetInnerHTML` foydalanuvchi matni bilan taqiqlangan (CLAUDE.md) | ➖ | ➖ |
| Eski listenerlar o'chirilmaydi | ✅ `useEffect` cleanup'lari (masalan `W:components/player/player-controller.tsx`) | ✅ | ✅ |
| Rasm keshlash | ✅ brauzer HTTP keshi + 🆕 service worker statik muqovalar uchun (`apps/web/public/sw.js`) | ✅ `expo-image` disk keshi (`M:components/ui/Cover.tsx`) | ✅ |
| Virtual DOM yo'q | ➖ React | ➖ React Native | ➖ React |
| Inline onclick | ➖ | ➖ | ➖ |
| Debounce yo'q (qidiruv) | ✅ `W:components/search/use-search.ts` (180 ms) | ✅ `M:app/(tabs)/search.tsx` (`useDebounced`, 250 ms) | ✅ `P:components/data-table.tsx` qidiruvi |
| Lazy loading yo'q (rasmlar) | ✅ `W:components/ui/cover-image.tsx` (`loading="lazy"`, `decoding="async"`) | ✅ `expo-image` faqat ko'rinadiganini yuklaydi | ✅ |
| Code splitting yo'q | ✅ Next.js App Router marshrut bo'yicha; hls.js dinamik import | ✅ Expo Router | ✅ |

## 3. Data va backend

| Band | Holat |
|---|---|
| Statik data, haqiqiy API yo'q | ✅ NestJS API (`apps/api`), PostgreSQL; mock faqat dev/demo (`W:lib/mock-guard.ts`) |
| LocalStorage faqat sozlamalar | ✅ server holati + qurilma sozlamalari (`W:stores/settings.ts`, `M:stores/settings.ts`) |
| Persistence yo'q | ✅ DB; mobil — `kvStorage` (`M:stores/library.ts`) |
| Qurilmalar sinxronizatsiyasi yo'q | ✅ pleylist sinxronlash (`M:features/playlistSync.ts`); 🆕 audio sifati profilga yoziladi va boshqa qurilmalarda qo'llanadi (`W:components/settings/audio-section.tsx`, `M:components/sheets/SettingsSheets.tsx`) |
| Inkonsistent ID'lar | ✅ UUID + Zod (`packages/shared`) |
| Duplikat data | ✅ normallashgan Prisma sxemasi (`apps/api/prisma/schema.prisma`) |
| Normalizatsiya yo'q | ✅ shu |

## 4. Audio pleyer

| Band | Web | Mobil |
|---|---|---|
| Audio faqat simulatsiya | ✅ HLS (`W:lib/audio/engine.ts`, hls.js) | ✅ react-native-track-player (`M:player/engine.native.ts`) |
| Progress bar ishlamaydi | ✅ `W:components/player/progress-bar.tsx` | ✅ `M:components/player/SeekBar.tsx` |
| Volume simulatsiya | ✅ `W:components/player/volume-control.tsx` | ✅ tizim ovozi |
| Ekvalayzer | 🆕 WebAudio 5 polosali biquad + presetlar (`W:lib/audio/dsp.ts`, `engine.ts`, `W:components/settings/audio-section.tsx`); graf faqat EQ/normallashtirish yoqilganda quriladi (CORS: HLS segmentlari CDN'dan `crossOrigin` bilan) | ⏸ RNTP'da DSP yo'q — native modul kerak (Android `Equalizer` AudioEffect / iOS `AVAudioUnitEQ`); sozlamalarda "faqat web" deb ko'rsatilgan (`profile.playbackNote`) |
| Crossfade | 🆕 ikki deck, teng quvvatli o'tish, 0–12 s (`W:lib/audio/engine.ts`, `W:stores/player.ts`) | ⏸ RNTP 4.1 crossfade'ni qo'llamaydi (bitta player instance); ikki player bilan qilish lock screen/notification'ni buzadi |
| Audio sifati tanlash | 🆕 tarif chegarasi (`GET /player/entitlements` → `maxQuality`) bilan qulflanadi, profilga sinxronlanadi (`W:components/settings/audio-section.tsx`) | 🆕 xuddi shunday (`M:components/sheets/SettingsSheets.tsx`, `M:features/quality.ts`) |
| Offline playback | ➖ webda shifrlangan offline yo'q (spec: faqat mobil) | ✅ `M:lib/offline/*` |
| Background audio (mobil) | ➖ | ✅ RNTP playback service (`M:player/service.native.ts`) |
| Media Session API (quloqchin tugmalari) | ✅ `W:components/player/player-controller.tsx` (play/pause/next/prev/seek + metadata) | ✅ RNTP capabilities — lock screen, Bluetooth/quloqchin (`M:player/engine.native.ts`) |
| Gapless playback | 🆕 keyingi trek oldindan yuklanadi va oraliqsiz almashtiriladi (`W:lib/audio/engine.ts` `preload`, sozlama "Pauzasiz ijro") | ✅ navbat native player'da (ExoPlayer / AVQueuePlayer) — keyingi element oldindan buferlanadi |
| Audio vizualizatsiya | ⏸ dekorativ ekvalayzer animatsiyasi bor (`W:components/ui/equalizer.tsx`); haqiqiy spektr (AnalyserNode) — mahsulot qarori yo'q, batareya/CPU sarfi | ⏸ native |

## 5. UX/UI

| Band | Web | Mobil | Studio/Admin |
|---|---|---|---|
| Skeletonlar yo'q | ✅ `W:components/ui/skeletons.tsx` (barcha view'larda) | ✅ `M:components/ui/Skeleton.tsx`, `M:components/DetailSkeleton.tsx` | ✅ `P:components/data-table.tsx` (loading qatorlari) |
| Spinnerlar yo'q | ✅ `W:components/ui/button.tsx` `loading` | ✅ `M:components/ui/Button.tsx` | ✅ `P:components/button.tsx` |
| Error holatlari | ✅ `W:components/ui/states.tsx` `ErrorState` + "Qayta urinish" | ✅ `M:components/ui/StateViews.tsx` | ✅ `P:components/states.tsx` |
| Bo'sh holatlar | ✅ ko'p ro'yxatlarda; 🆕 bosh sahifa, chartlar, janrlar ro'yxati, janr treklari, artist treklari (`W:components/views/{home,charts,genre,artist}-view*.tsx`) | ✅ `EmptyState` (kutubxona, pleylist, tarix, qidiruv) | ✅ `EmptyState` / DataTable bo'sh qatori |
| Drag-and-drop (pleylist) | ✅ dnd-kit + klaviatura sensori (`W:components/views/playlist-view.tsx`); 🆕 ekran o'quvchi e'lonlari (`dnd.*` i18n), menyuda "Yuqoriga/Pastga surish" muqobili (`W:components/track/track-menu.tsx`) | 🆕 uzoq bosib surish (`M:components/ReorderableTrackList.tsx`, `M:features/reorder.ts`) + VoiceOver/TalkBack amallari "Yuqoriga/Pastga/Olib tashlash"; server reorder API sinxron orqali (`M:stores/library.ts` → `PUT /playlists/:id/tracks`) | ✅ `P:components/sortable-list.tsx` |
| Klaviatura yorliqlari | 🆕 Space, ←/→ (5 s), Shift+←/→ (trek), ↑/↓ ovoz, M, L (layk), `/` qidiruv, `?` yordam oynasi; input ichida ishlamaydi (`W:lib/keyboard-shortcuts.ts`, `W:components/player/shortcuts.tsx`) | ➖ sensorli | ✅ buyruqlar palitrasi + hotkey'lar (`P:components/command-palette.tsx`, `P:hooks/use-hotkeys.ts`) |
| Tooltiplar yo'q | 🆕 ikonkali tugmalarda CSS tooltip (hover + klaviatura fokusi), `aria-label` saqlanadi (`W:components/ui/icon-button.tsx`, `W:app/globals.css` `.zn-tip`) | ➖ sensorli; har ikonkali tugmada majburiy `accessibilityLabel` (`M:components/ui/IconButton.tsx`) | 🆕 `size="icon"` tugmalarda `aria-label` → `title` (`P:components/button.tsx`) |
| O'chirishda tasdiqlash yo'q | 🆕 pleylistni o'chirish tasdiqlash oynasi (`W:components/ui/confirm-dialog.tsx`); ✅ pleylistdan olib tashlash — "Bekor qilish" toasti | 🆕 pleylistni o'chirish (tasdiq + 6 s ichida bekor qilish, serverga keyin yuboriladi), trekni olib tashlash (bekor qilish), tarixni tozalash (tasdiq + bekor qilish) (`M:app/playlist/[id].tsx`, `M:stores/library.ts`) | ✅ `ConfirmDialog` / step-up (`P:components/feedback.tsx`; masalan `S:app/(cabinet)/team/page.tsx`, `roster/page.tsx`) |
| Sahifa o'tishlari | ✅ `W:app/(main)/template.tsx` (motion, reduced-motion hurmat qilinadi) | ✅ Expo Router native o'tishlari | ➖ ish paneli — ataylab yo'q |
| Ro'yxat animatsiyalari | ✅ motion `layout` (navbat, pleylist); `MotionConfig reducedMotion="user"` | ✅ reanimated `entering/exiting`; 🆕 surishda qo'shni qatorlar siljishi, `useReducedMotion` | ✅ |
| Mikro-interaksiyalar (layk) | ✅ `W:components/ui/heart-button.tsx` | ✅ `M:components/ui/HeartButton.tsx` + haptika | ✅ |

## 6. Responsive va a11y

| Band | Web | Mobil | Studio/Admin |
|---|---|---|---|
| Planshet (768–1024) | ✅ `md:` ixcham sidebar (`W:components/layout/sidebar.tsx`) | ✅ `supportsTablet`, kenglikka qarab o'lchamlar | ✅ `P:components/app-shell.tsx` |
| <375 px | ✅ 360/390 px skrinshotlarda gorizontal overflow yo'q; 🆕 sozlamalar switch'i tuzatildi (`W:components/settings/controls.tsx`) | ✅ `useWindowDimensions` asosida o'lchamlar | ✅ |
| Landshaft | ✅ responsive grid | 🆕 to'liq pleyer landshaftda ikki ustunli (`M:components/player/FullPlayer.tsx`), detal muqovasi balandlik bo'yicha cheklangan (`M:components/DetailLayout.tsx`) | ✅ |
| Print stillari | ✅ huquqiy sahifalar; 🆕 umumiy print qoidalari, pleyer/navigatsiya `print:hidden` (`W:app/globals.css`) | ➖ | ⏸ hisobotlar CSV eksport orqali (`P:lib/csv.ts`); print stillari talab qilinmagan |
| ARIA label'lar | ✅ `IconButton` `label` majburiy; skaner: ikonkali tugma `aria-label`siz — 0 ta | ✅ `accessibilityLabel` majburiy | ✅ (skaner 0) |
| Fokus boshqaruvi | ✅ modal focus trap/qaytarish (`W:components/ui/modal.tsx`); 🆕 marshrut almashganda fokus `#main` ga va e'lon (`W:components/layout/route-focus.tsx`) | ✅ `accessibilityViewIsModal` (to'liq pleyer, bottom sheet) | ✅ Radix dialoglar |
| Alt matnlar | ✅ `CoverImage alt` / `a11y.cover` | ✅ `Cover label` | ✅ `P:components/avatar.tsx` |
| Rang kontrasti | ✅ brend: oq/kulrang matn `#09090b` fonda, oltin aksent — WCAG AA | ✅ | ✅ |
| Skip link | ✅ `W:components/layout/app-shell.tsx` (`a11y.skipToContent`) | ➖ | ✅ `P:components/app-shell.tsx` |
| Semantik HTML | ✅ `nav`, `main`, `section aria-labelledby`, `role="row"` ro'yxatlar | ➖ | ✅ |

## 7. Qidiruv va filtr

| Band | Holat |
|---|---|
| Qidiruv simulatsiya | ✅ `API:search/*` (PostgreSQL FTS), web/mobil haqiqiy so'rov |
| Autocomplete | ✅ web buyruq palitrasi darhol natija beradi (`W:components/search/command-palette.tsx`); API `GET /search/suggest` bor |
| Qidiruv tarixi | ✅ `W:stores/settings.ts` `recentSearches`, `M:stores/recentSearches.ts` |
| Qidiruv takliflari | ⏸ `GET /search/suggest` API'da tayyor, klient UI'ga ulash ijtimoiy/kashf qilish ishlari bilan birga (boshqa agent zonasi) |
| Filtrlar (tur bo'yicha) | ✅ web qidiruvda tablar (`W:components/views/search-view.tsx`), mobil segmentlar |
| Saralash | ✅ chartlar davri, kutubxona saralash; panel DataTable saralash |
| Multi-filter | ✅ panel DataTable (`P:components/data-table.tsx`) |
| Filtrlarni saqlash | ✅ panel `useLocalStorage` (`P:hooks/use-local-storage.ts`) |

## 8. Xavfsizlik va amaliyotlar

| Band | Holat |
|---|---|
| XSS (innerHTML) | ✅ JSX; markdown xavfsiz renderer (`W:components/legal/legal-markdown.tsx`); qoida CLAUDE.md'da |
| CSP yo'q | ✅ nonce'li qat'iy CSP (`W:middleware.ts`); 🆕 `sw.js`/`icons/` statik deb chiqarildi |
| Input validatsiya | ✅ Zod (`packages/shared`) API va klientda |
| Inline JS | ✅ `script-src 'nonce-…' 'strict-dynamic'` |
| ES modullar, build, minifikatsiya, transpilatsiya | ✅ Next.js / Expo / Turborepo |
| Testlar yo'q | ✅ vitest/jest/e2e; 🆕 shu ish uchun testlar (pastda) |
| Hujjatlar | ✅ `docs/*`, JSDoc izohlar |

## 9. Performance

| Band | Holat |
|---|---|
| 79 KB CSS / 89 KB JS | ✅ Tailwind purge, marshrut bo'yicha chunk'lar, `optimizePackageImports` |
| Code splitting / tree shaking | ✅ Next.js/Metro |
| Full innerHTML re-render, memo | ✅ React, `memo` (masalan `M:components/TrackRow.tsx`) |
| So'rovlarni guruhlash | ✅ TanStack Query dedup/kesh |
| Rasm optimizatsiyasi (WebP, lazy) | ✅ lazy (`W:components/ui/cover-image.tsx`); muqova o'lchamlari worker'da tayyorlanadi; `expo-image` |
| CDN | ✅ `NEXT_PUBLIC_CDN_URL` (media va muqovalar) |
| Service worker | 🆕 PWA: `W:app/manifest.ts`, `apps/web/public/icons/*`, `apps/web/public/sw.js` (faqat `/_next/static`, ikonkalar, demo muqovalar; HTML, API, media, kalitlar, boshqa domenlar HECH QACHON keshlanmaydi — `W:lib/sw.test.ts`), ro'yxatdan o'tkazish faqat production'da (`W:components/pwa-register.tsx`) |
| HTTP/2 push | ➖ brauzerlar server push'ni olib tashlagan (Chrome 106+); o'rniga `preload`/103 Early Hints proksi darajasida |

## 10. Funksiyalar

| Band | Holat |
|---|---|
| Foydalanuvchi profillari | ✅ profil/sozlamalar (web/mobil); profilni tahrirlash — boshqa agent zonasi |
| Follow tizimi | ✅ artistga obuna (`W:hooks/use-library.ts`, `M:stores/library.ts`) |
| Izohlar | ⏸ ijtimoiy funksiyalar (izohlar, tavsiyalar, radio, ulashish havolalari) parallel agentga berilgan |
| Ulashish | ✅ `navigator.share`/nusxalash (`W:components/track/track-menu.tsx`), `M:lib/share.ts` |
| Hamkorlikdagi pleylistlar | ➖ **spetsifikatsiya chiqarib tashlagan** — boshlangan migratsiya/API/UI olib tashlandi |
| Tavsiyalar | ⏸ API bor (`API:recommendations/*`), klient UI — ijtimoiy/kashf qilish agenti |
| Radio rejimi | ⏸ API bor (`POST /radio`), klient UI — o'sha agent |
| Mood/faoliyat pleylistlari | ✅ tahririyat to'plamlari va janrlar (`API:discovery/*`) |
| Trending | ✅ chartlar (`W:components/views/charts-view.tsx`), bosh sahifa "Trendda" |
| Sinxron qo'shiq matni | ✅ `W:components/player/lyrics-view.tsx`, `M:components/player/LyricsView.tsx` |
| Uyqu taymeri | 🆕 web: 5–90 daqiqa yoki "qo'shiq oxirida", pleyer panelida (`W:components/player/sleep-timer.tsx`, `W:stores/player.ts`); ✅ mobil (`M:components/sheets/SettingsSheets.tsx`) |
| Crossfade | 🆕 web (yuqorida); ⏸ mobil (RNTP cheklovi) |
| Ovoz normallashtirish | 🆕 API `stream` javobida EBU R128 `gainDb` (`API:player/loudness.ts`, `loudness_target_lufs` sozlamasi, true peak −1 dBTP chegarasi); web — WebAudio GainNode (kuchaytirish ham), mobil — `TrackPlayer.setVolume` (faqat pasaytirish, RNTP'da >1 yo'q) (`M:player/loudness.ts`); sozlama "Ovoz balandligini tenglashtirish" |
| Spatial audio | ⏸ Dolby Atmos/AAC 5.1 kontent va litsenziya yo'q; mahsulot qarori kerak |

---

## Shu ishda qo'shilgan testlar

- API: `apps/api/src/player/loudness.spec.ts` (3), `apps/api/test/player.e2e-spec.ts` — `gainDb` stream javobida.
- Web (vitest): `lib/audio/dsp.test.ts` (5), `stores/player.test.ts` — uyqu taymeri, crossfade, gapless (5 yangi), `lib/keyboard-shortcuts.test.ts` (4), `lib/sw.test.ts` (2), `messages` (yangi kalitlar 4 tilda).
- Mobil (jest): `__tests__/playlistEdit.test.ts` (tartiblash, o'chirish/bekor qilish, sinxron, normallashtirish, sifat chegarasi).
- panel-ui: `components/button.test.ts`.

## Migratsiyalar

Yo'q. (Hamkorlik migratsiyasi spetsifikatsiyaga zid bo'lgani uchun olib tashlandi; `gainDb` mavjud `loudness_lufs`/`true_peak_db` ustunlaridan hisoblanadi.)
