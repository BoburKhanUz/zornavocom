# ZoʻrNavo — Texnik topshiriq

Manba (tahrirlanadigan asl nusxa): https://claude.ai/artifact/VinHXcFCv4UgAG15tX9ZqU — 2026-12-22

## Umumiy ko’rinish

Zornavo — O’zbekiston uchun musiqa streaming platformasi: web, Android va iOS’da tinglash, san’atkor va leybllar uchun kabinetlar, hamma narsani boshqaradigan admin panel. Birinchi versiya bepul ishga tushadi, lekin Premium, reklama va to’lovlar infratuzilmasi boshidan quriladi.

- **Auditoriya:** barcha yoshdagi tinglovchilar, O’zbekistonda va xorijdagi o’zbeklar.
- **Kontent:** asosan o’zbek musiqasi; leybllar bilan shartnomadan keyin jahon musiqasi.
- **Kim yuklaydi:** admin, mustaqil san’atkorlar va leybllar. Har bir trek moderatsiyadan o’tadi.
- **Kirish:** faqat ro’yxatdan o’tgan foydalanuvchilar tinglay oladi.
- **Ishlab chiqish:** loyihani Claude ko’p agentlar bilan quradi, shuning uchun butun stek bitta tilda (TypeScript) va bitta monorepoda.

Asosiy tamoyillar:

1. **Hamma narsa sozlamada.** Skip limiti, reklama chastotasi, tarif narxlari, platforma ulushi kabi qiymatlar admin paneldan o’zgaradi, kod qayta yozilmaydi.
2. **Kelajakka joy.** Baza va API keyingi bosqichlarga (E-IMZO, `adv.zornavo.com`, Hi-Fi, do’stlar lentasi) moslab quriladi.
3. **Shaxsiy ma’lumot O’zbekistonda.** Foydalanuvchi ma’lumotlari O’zbekistondagi serverda, media fayllar R2/S3’da.
4. **Dizayn shablondan.** SADO shablonidagi qora fon va oltin aksent Zornavo brendiga aylantiriladi.

## Rollar va domenlar

Bitta akkaunt bir nechta rolga ega bo’lishi mumkin (masalan, leybl egasi o’zi ham xonanda) va bitta login bilan barcha ruxsat etilgan panellarga kiradi.

| Manzil | Kim uchun | Bosqich |
| --- | --- | --- |
| `zornavo.com` | Tinglovchilar: web pleyer | MVP |
| `artist.zornavo.com` | San’atkorlar: mustaqil va leyblga tegishli | MVP |
| `leybl.zornavo.com` (+ `label.zornavo.com` yo’naltiriladi) | Leybllar | MVP |
| `admin.zornavo.com` | Adminlar va moderatorlar | MVP |
| `api.zornavo.com` | Backend API (web, mobil, kabinetlar) | MVP |
| `cdn.zornavo.com` | Audio, rasm, video (R2 orqali) | MVP |
| `adv.zornavo.com` | Reklama beruvchilar kabineti | Keyingi bosqich |

Rollar:

| Rol | Asosiy huquqlar |
| --- | --- |
| Tinglovchi | Tinglash, pleylist, layk, obuna, izoh, ulashish, offline (Premium) |
| San’atkor | O’z profili, treklar yuklash, statistika, daromad, shartnoma imzolash |
| Leybl a’zosi | O’z san’atkorlarini boshqarish, ular nomidan yuklash, umumiy statistika va daromad |
| Moderator | Treklar, izohlar va profillarni tekshirish, tasdiqlash yoki rad etish |
| Admin | Hamma narsa: kontent, foydalanuvchilar, tariflar, reklama, sozlamalar, moliya |
| Super admin | Adminlarni boshqarish, tizim sozlamalari, audit jurnali |

Leybl ichida ham rollar bo’ladi (egasi, menejer, faqat ko’ruvchi), chunki leyblda bir nechta xodim ishlaydi.

## Tinglovchi ilovasi (web va mobil)

Web (`zornavo.com`) va mobil ilova (iOS, Android) bir xil funksiyalarga ega va bitta API’dan foydalanadi. Interfeys 4 tilda: o’zbek (lotin), o’zbek (kirill), rus, ingliz.

**Kirish va akkaunt**

- Ro’yxatdan o’tish: telefon + SMS kod, email, Google, Telegram. Apple Store talabi bo’yicha iOS’da “Sign in with Apple” ham qo’shiladi.
- Ro’yxatdan o’tmasdan tinglab bo’lmaydi; bosh sahifa va katalog ko’rinadi, ijro tugmasi kirishga yo’naltiradi.
- Profil: ism, avatar, ommaviy pleylistlar; bir nechta qurilmada sessiyalar ro’yxati va ularni o’chirish.

**Tinglash**

- Pleyer: ijro/pauza, oldingi/keyingi, shuffle, repeat, navbat, progress, ovoz balandligi.
- Fonda va ekran o’chiq holda tinglash (mobil), qulflangan ekran va quloqchin tugmalari (Media Session).
- Crossfade, gapless, ekvalayzer, uyqu taymeri, audio sifatini tanlash.
- Offline: faqat ilova ichida, shifrlangan fayllar (Premium). Muddati o’tganda yoki obuna tugaganda qayta tekshiriladi.
- Android Auto va CarPlay (keyingi bosqich).

**Kontent**

- Bosh sahifa: premyeralar, trendlar, yangi relizlar, tavsiyalar, to’plamlar.
- Artist, albom, trek, janr, to’plam, video va ringtonlar sahifalari.
- Qo’shiq matni: oddiy va sinxron (karaoke).
- Klip va videolar: Zornavo’ga yuklangan fayl yoki YouTube havolasi.
- “E” (18+) belgisi va sozlamalarda “18+ kontentni yashirish”.

**Kashf qilish**

- Qidiruv: treklar, artistlar, albomlar, pleylistlar; lotin va kirill avtomatik moslanadi, xatolarga chidamli.
- Tavsiyalar (“sizga yoqishi mumkin”), trek yoki artist bo’yicha radio, kayfiyat pleylistlari, haftalik yangi tavsiyalar.
- Chartlar: kunlik, haftalik, oylik; janr bo’yicha.
- Yil yakunlari (“Zornavo Wrapped”).

**Kutubxona va ijtimoiy**

- Layklar, pleylistlar (yaratish, tahrirlash, ommaviy yoki yopiq), tinglash tarixi.
- Artistlarga obuna va yangi reliz haqida bildirishnoma.
- Izohlar treklar ostida, layk va javob bilan; shikoyat qilish.
- Ulashish: trek, albom, pleylist havolasi; Telegram va Instagram Stories uchun chiroyli rasm.
- Pleylistni havola orqali ulashish (birgalikda tahrirlash yo’q).

**Bildirishnomalar:** push (mobil), web va ilova ichida: yangi relizlar, izohga javob, tizim xabarlari.

## San’atkor va leybl kabinetlari

Ikkala kabinet bitta Next.js ilovasida yoziladi va domenga qarab menyu o’zgaradi: `artist.zornavo.com` san’atkor menyusini, `leybl.zornavo.com` leybl menyusini ochadi. Umumiy qismlar (yuklash formasi, statistika grafiklari, shartnomalar) bir marta yoziladi.

**Ulanish va tasdiqlash**

- San’atkor yoki leybl ro’yxatdan o’tadi va ariza to’ldiradi: ism yoki kompaniya nomi, hujjatlar, ijtimoiy tarmoqlar, bank rekvizitlari.
- Admin arizani tekshiradi va “tasdiqlangan” belgisini beradi.
- Mavjud artist sahifasiga egalik da’vosi (“bu mening sahifam”): admin tasdiqlagandan keyin sahifa san’atkorga biriktiriladi.

**Kontent yuklash**

- Treklar, albomlar, EP va singllar: audio (WAV, FLAC yoki 320 kbps MP3), muqova (kamida 1000x1000, tavsiya 3000x3000), mualliflar (so’z, musiqa, ijrochi), janr, til, reliz sanasi, ISRC kodi (ixtiyoriy), “E” belgisi.
- Qo’shiq matni: oddiy matn va sinxronlash vositasi (qo’shiq ijro etilganda har bir qatorni bosib vaqt belgilash) yoki tayyor LRC fayl.
- Video: fayl yuklash yoki YouTube havolasi. Ringtonlar: trekdan parcha kesish yoki alohida fayl.
- Reliz sanasini oldindan rejalashtirish va premyera (keyin “erta kirish” Premium uchun).
- Holatlar: Qoralama, Moderatsiyada, Rad etilgan (sababi bilan), Rejalashtirilgan, Chiqarilgan, Olib tashlangan.

**Shartnoma va imzo**

- Shartnoma matni ekranda, “roziman” belgisi va telefonga kelgan SMS kod imzo hisoblanadi.
- Har bir imzo saqlanadi: kim, qachon, IP, qurilma, shartnoma versiyasi va matnining xeshi. Imzolangan PDF yaratiladi.
- Shartnoma yangilanganda qayta imzolash so’raladi. E-IMZO keyingi bosqichda qo’shimcha usul sifatida ulanadi.

**Statistika**

- Tinglashlar, tinglovchilar, obunachilar, layklar, pleylistlarga qo’shilishlar: kunlik, haftalik, oylik.
- Tinglovchilar geografiyasi (shahar, davlat), yoshi, jinsi, qurilmasi.
- Qaysi manbadan tinglangan: qidiruv, tavsiya, pleylist, artist sahifasi.
- Eng ko’p tinglangan treklar va CSV eksport.

**Daromad**

- Oylik hisobot: tinglashlar soni, ulush va hisoblangan summa (pro-rata, Monetizatsiya bo’limiga qarang).
- To’lov tarixi va chiqarib olish so’rovi (bank kartasi yoki hisob raqam).
- Boshida platforma bepul bo’lgani uchun summa 0 bo’ladi, lekin statistika yuritiladi.

**Leybl kabineti qo’shimchalari**

- San’atkorlarni taklif qilish (havola yoki SMS) va ro’yxatni boshqarish.
- Har bir san’atkor uchun ruxsatlar: o’zi yuklay oladimi, profilini tahrirlay oladimi, daromadini ko’ra oladimi.
- Barcha san’atkorlar bo’yicha umumiy statistika va daromad; daromad leyblga tushadi.
- Leybl xodimlari: egasi, menejer, faqat ko’ruvchi.

**San’atkor kabineti qo’shimchalari**

- Profil: rasm, banner, bio, ijtimoiy tarmoqlar, konsertlar.
- Muxlislar izohlariga javob berish.
- Leyblga qo’shilish taklifini qabul qilish yoki rad etish; leybldan chiqqanda kabinet saqlanadi.

## Admin panel

`admin.zornavo.com` platformadagi hamma narsani boshqaradi. Har bir admin harakati audit jurnaliga yoziladi, ikki bosqichli tasdiqni (2FA) har bir admin o'zi yoqadi yoki o'chiradi (ixtiyoriy).

| Bo’lim | Nimalarni boshqaradi |
| --- | --- |
| Dashboard | Faol foydalanuvchilar, tinglashlar, yangi ro’yxatdan o’tganlar, moderatsiya navbati, tizim holati |
| Moderatsiya | Treklar, albomlar, videolar, izohlar, profillar navbati; tinglab ko’rish, tasdiqlash yoki sababi bilan rad etish; shikoyatlar |
| Katalog | Artistlar, albomlar, treklar, janrlar, to’plamlar, bosh sahifa bannerlari, chartlar; admin o’zi ham yuklay oladi |
| Foydalanuvchilar | Qidirish, profilni ko’rish, bloklash, sessiyalarni o’chirish, rollar berish |
| San’atkor va leybllar | Arizalarni tasdiqlash, “tasdiqlangan” belgisi, egalik da’volari, leybl va san’atkor bog’lanishlari, avtomatik tasdiq huquqi |
| Shartnomalar | Shablonlar va versiyalar, imzolanganlar ro’yxati, PDF’lar |
| Tariflar va obunalar | Tariflar (Individual, Duo, Oila, keyinroq Talaba), narxlar, sinov muddati, promo-kodlar, “hamma bepul” rejimi |
| To’lovlar | Click, Payme, Uzum, xalqaro karta tranzaksiyalari, qaytarishlar, xatolar |
| Royalti | Oylik pro-rata hisob-kitob, platforma ulushi, san’atkor va leybllarga to’lovlar, chiqarib olish so’rovlari |
| Reklama | Kampaniyalar (banner, video, pleyerdagi muqova), muddat, auditoriya (til, shahar, yosh), chastota, ko’rish va bosish statistikasi |
| Bildirishnomalar | Push va email xabarlarni hammaga yoki segmentga yuborish |
| Sozlamalar | Skip limiti, reklama chastotasi, minimal tinglash vaqti (30 s), SMS provayderlar tartibi, tillar, tizim xabarlari |
| Adminlar va audit | Adminlar va ularning ruxsatlari, kim nima qilgani jurnali |

## Kontent: audio, video, matnlar va moderatsiya

Yuklangan har bir fayl avtomatik qayta ishlanadi va admin tasdiqlamaguncha tinglovchilarga ko’rinmaydi.

**Audio yo’li (yuklashdan tinglashgacha)**

1. Kabinet faylni to’g’ridan-to’g’ri R2’ga yuklaydi (vaqtinchalik imzolangan havola orqali, server orqali o’tmaydi).
2. Navbatdagi ishchi (worker) faylni tekshiradi: format, davomiylik, buzilmaganligi, ovoz balandligi (LUFS).
3. FFmpeg faylni HLS formatiga aylantiradi: AAC 64, 128 va 256 kbps (keyinroq FLAC lossless). Segmentlar AES-128 bilan shifrlanadi.
4. Asl fayl alohida yopiq bucket’da saqlanadi; ringtonlar uchun 30 soniyalik parcha va oldindan eshitish (preview) yaratiladi.
5. Trek “Moderatsiyada” holatiga o’tadi va admin navbatiga tushadi.
6. Tasdiqlangandan keyin qidiruv indeksiga qo’shiladi va reliz sanasida ochiladi.

**Tinglash xavfsizligi**

- Audio faqat `cdn.zornavo.com` orqali, qisqa muddatli imzolangan havolalar bilan beriladi; shifrlash kaliti faqat kirgan foydalanuvchiga API orqali beriladi.
- Offline fayllar qurilmada shifrlangan holda saqlanadi va ilovadan tashqarida ochilmaydi.
- Tinglash 30 soniyadan keyin hisoblanadi; bitta foydalanuvchining g’ayritabiiy tez-tez tinglashi va botlar filtrlanadi.

**Video:** yuklangan fayl HLS’ga (360p, 720p, 1080p) aylantiriladi yoki YouTube havolasi saqlanib, ichki pleyerda ko’rsatiladi.

**Qo’shiq matni:** oddiy matn va sinxron matn (LRC formatida, qator boshlanish vaqtlari bilan) saqlanadi; pleyerda joriy qator ajratib ko’rsatiladi.

**Moderatsiya qoidalari**

- Tekshiriladi: audio sifati, muqova, metama’lumotlar, mualliflik huquqi (dublikat va boshqa birovning treki), “E” belgisi to’g’riligi.
- Avtomatik yordam: audio barmoq izi (fingerprint) orqali dublikatlarni aniqlash, muqovada taqiqlangan kontentni tekshirish (keyingi bosqich).
- Rad etilganda sabab tanlanadi va san’atkorga bildirishnoma boradi.
- Ishonchli san’atkor va leybllarga “avtomatik tasdiq” berilishi mumkin; ular uchun tekshiruv keyinroq o’tkaziladi.
- Izohlar: so’kinish filtri, shikoyat tugmasi, moderator navbati.

## Monetizatsiya: Premium, reklama va to’lovlar

Ishga tushganda platforma to’liq bepul (“hamma bepul” rejimi admin panelda yoqilgan). Premium, reklama va to’lovlar to’liq quriladi va bitta sozlama bilan yoqiladi.

**Bepul va Premium farqi**

Hamma qiymat admin panelda (`settings` jadvali) o’zgartiriladi, kodda yozilmaydi. “Hamma bepul” rejimi (`all_free_mode`, ishga tushganda yoqilgan) hammasidan ustun — u yoqilganda hamma Premium imkoniyatlaridan foydalanadi. Web `/premium` va mobil Premium ekranidagi taqqoslash jadvali shu sozlamalardan quriladi (`packages/shared` `buildPlanComparison`).

| Imkoniyat | Bepul | Premium |
| --- | --- | --- |
| Reklama (`ads_enabled`, `ad_frequency_tracks` — standart har 3 trekdan keyin audio + banner) | Bor | Yo’q |
| Albom, pleylist va “Yoqqanlar”da trek tanlash (`free_shuffle_only`, standart yoqilgan) | Faqat aralash (shuffle) ijro; qidiruv va bitta trek sahifasi tanlangan trekni ijro etadi | Istalgan trek |
| Skip (keyingisiga o’tish) (`free_skip_limit_per_hour`, standart 6; 0 — cheksiz) | Soatiga 6 ta, limit tugasa teskari sanoqli oyna | Cheksiz |
| “Bittasini takrorlash” | Yo’q | Bor |
| Audio sifati (`free_max_quality` / `premium_max_quality`) | 128 kbps | 256 kbps, keyinroq lossless |
| Offline (ilova ichida) (`offline_requires_premium`) | Yo’q | Bor |
| “Mening to’lqinim”ni sozlash (`oqim_access`) | Yo’q (yoki oddiy) | To’liq |
| Fonda va ekran o’chiq tinglash | Bor | Bor |
| Klip va videolar | Reklama bilan | Reklamasiz, fonda ham |
| Premyeralarga erta kirish | Yo’q | Bor |
| Crossfade va ekvalayzer | Oddiy | To’liq |
| Ringtonlarni yuklab olish | Cheklangan | Cheksiz |
| “To’lqin” (trek/artist/albomdan cheksiz oqim) | Asosiy to’lqin (radio dvigateli) | O’rganadigan to’lqin + chuqur sozlash (kayfiyat, mashg’ulot, til, tanishlik, “Yoqmadi”) |
| Profilda Premium belgisi | Yo’q | Bor |

**Xush kelibsiz sinov:** yangi foydalanuvchi ro’yxatdan o’tgach `welcome_trial_days` (standart 30, 0 — o’chiq) kun bepul Premium oladi — karta talab qilinmaydi, bir foydalanuvchiga bir marta (`billing_trial_once_per_user` yoqilgan bo’lsa tarif sinovi ham qayta berilmaydi). “Hamma bepul” davrida ro’yxatdan o’tganlar sinovni Premium yoqilgandan keyin oladi. Profil/sozlamalarda “Premium sinov: X kun qoldi”, tugashidan 3 va 1 kun oldin eslatma (`welcome_trial_reminder_days`), keyin bepul tarifga o’tadi.

Bepul tarif cheklovlari (aralash ijro, skip limiti, sifat, offline, to’lqin sozlamasi, erta kirish) bitta umumiy upsell oynasi (PremiumGate) orqali Premium afzalliklarini ko’rsatadi.

Hamma uchun bepul: qo’shiq matnlari, pleylistlar, tavsiyalar, asosiy to’lqin (radio), uyqu taymeri, Wrapped. To’lqinning o’rganadigan dvigateli va chuqur sozlash — Premium (`oqim_access`, batafsil: docs/OQIM.md).

**Tariflar:** Individual, Duo (2 kishi), Oila (6 kishigacha, bitta to’lovchi va taklif qilingan a’zolar); Talaba keyingi bosqichda. Har bir tarifda oylik va yillik narx, sinov muddati va promo-kodlar. Narxlar admin panelda belgilanadi.

**To’lovlar**

- Click, Payme, Uzum Bank va xalqaro kartalar (Visa, Mastercard) har biri alohida adapter orqali ulanadi.
- Avtomatik oylik yechish (karta saqlangan bo’lsa) yoki qo’lda uzaytirish; to’lov o’tmasa 3 kunlik imtiyoz davri.
- iOS va Android ilovalarida raqamli obuna sotish uchun App Store va Google Play o’z to’lov tizimini talab qilishi mumkin; bu qonuniy talabga qarab hal qilinadi (Xavfsizlik va qonunchilik bo’limiga qarang).
- Har bir to’lov uchun chek (fiskal chek talabi tekshiriladi).

**Reklama**

- Turlari: banner (ilova va saytda), trek o’tkazilganda yoki treklar orasida video reklama, pleyerda muqova o’rnida chiqib turadigan reklama.
- Admin kampaniya yaratadi: material, muddat, auditoriya (til, shahar, yosh, qurilma), kunlik limit, chastota (masalan, har 3 trekda bitta).
- Statistika: ko’rishlar, bosishlar, to’liq ko’rilgan videolar.
- `adv.zornavo.com` keyingi bosqichda: reklama beruvchi o’zi kampaniya ochadi va to’laydi.

**Erta tinglash (presale)**

San’atkor relizni ommaviy premyeradan oldin belgilangan narxda (so’m) sotuvga qo’yadi. Muxlis artist ulashgan havola orqali sotib oladi va premyeragacha tinglaydi. Muxlisga qo’llab-quvvatlovchi raqami (#N) beriladi va profilda belgi ko’rinadi.
- Jarayon: moderatsiya, leybl tasdig’i, huquq kafolati.
- To’lov: web’da mahalliy provayderlar. Mobil ilovada kanal platformaga qarab sozlanadi: App Store / Google Play ichki xaridi, mahalliy provayder yoki “faqat web”.
- Pul alohida daftarda hisoblanadi: komissiya va hold muddati sozlamalarda. Bu pul pro-rata royalti fondiga kirmaydi.
- Bekor qilinsa yoki premyera kechiksa, pul avtomatik qaytariladi.
- Oqim shifrlangan HLS: kalit tokeni, qurilma limiti; preview alohida 30 soniyalik rendition.

Batafsil: `docs/PRESALE.md`.

**Royalti: pro-rata hisob-kitob**

Har oy oxirida:

1. Shu oydagi jami daromad yig’iladi (obunalar va reklama, to’lov tizimlari komissiyasi va soliqlar ayirilgandan keyin).
2. Platforma ulushi ayiriladi (foizi admin panelda belgilanadi).
3. Qolgan summa har bir trek egasiga uning hisoblangan tinglashlari ulushiga qarab bo’linadi: `summa = qolgan_fond × (egasining tinglashlari / jami hisoblangan tinglashlar)`.
4. Leyblga tegishli treklar daromadi leyblga, mustaqil san’atkornikiga o’ziga yoziladi.
5. Hisobot kabinetlarda chiqadi; minimal summadan oshganda chiqarib olish mumkin.

## Arxitektura va texnologiyalar

To’rtta ilova (mobil, web, kabinetlar, admin) bitta NestJS API’ga murojaat qiladi. Og’ir ishlar (transkodlash, royalti) alohida worker’da, media fayllar esa Cloudflare CDN orqali R2’dan uzatiladi.

*Diagram: Barcha ilovalar bitta API orqali ishlaydi, media fayllar R2’da (Zornavo arxitekturasi · 4 ilova, 1 API, 3 ma'lumot ombori)*

Mobil ilova · iOS, Android\
Web pleyer · zornavo.com\
Kabinetlar · artist, leybl\
Admin panel · admin.zornavo.com\
Cloudflare: DNS, CDN, WAF va DDoS himoyasi\
afzal.cloud · O’zbekiston · Docker\
Traefik: HTTPS va domenlarni xizmatlarga yo’naltiradi\
API · NestJS · auth, katalog, pleylist, to’lov, statistika\
Worker · BullMQ · FFmpeg HLS, royalti, bildirishnomalar\
PostgreSQL · asosiy ma’lumotlar\
Redis · kesh, navbatlar, sessiyalar\
Meilisearch · qidiruv, lotin va kirill\
Cloudflare R2 · audio, video, rasm, backup\
S3 yoki Backblaze · R2 va DB zaxira nusxasi\
Tashqi xizmatlar · SMS, to’lov, Google, Telegram

Chapdagi chiziq audio va rasmlar serverdan emas, to’g’ridan-to’g’ri R2’dan CDN orqali foydalanuvchiga borishini ko’rsatadi.

| Qism | Texnologiya | Nega |
| --- | --- | --- |
| Monorepo | pnpm + Turborepo, TypeScript | Bitta til, umumiy turlar; agentlar parallel ishlaydi |
| Backend API | NestJS, Prisma, PostgreSQL 16 | Modulli tuzilma, kuchli turlar, migratsiyalar |
| Navbatlar | BullMQ + Redis | Transkodlash, bildirishnomalar, hisob-kitoblar |
| Audio | FFmpeg, HLS (AAC), AES-128 | Barcha qurilmalarda ishlaydi, sifatni avtomatik moslaydi |
| Qidiruv | Meilisearch | Tez, xatolarga chidamli, lotin va kirill sinonimlari |
| Web, kabinetlar, admin | Next.js (App Router), Tailwind, shadcn/ui | SEO uchun server rendering, umumiy komponentlar |
| Mobil | React Native (Expo), react-native-track-player | iOS va Android bitta koddan, fonda audio, offline |
| API kelishuvi | OpenAPI + `packages/shared` (Zod sxemalar) | Web va mobil uchun avtomatik klient |
| Tarjimalar | i18next, 4 til | Barcha ilovalarda bir xil kalitlar |
| Infra | Docker Compose, Traefik, GitHub Actions | Oddiy deploy, keyin Kubernetes’ga o’tish mumkin |

Monorepo tuzilmasi: `apps/api`, `apps/worker`, `apps/web`, `apps/studio` (artist va leybl), `apps/admin`, `apps/mobile`, `packages/shared`, `packages/ui`, `infra/` (Docker, backup, monitoring).

## Ma’lumotlar bazasi modeli

PostgreSQL’da asosiy jadvallar quyidagi guruhlarga bo’linadi. Barcha ID’lar UUID, har bir jadvalda `created_at` va `updated_at`, o’chirish “yumshoq” (`deleted_at`).

| Guruh | Jadvallar | Izoh |
| --- | --- | --- |
| Akkauntlar | `users`, `auth_identities` (telefon, email, Google, Telegram, Apple), `sessions`, `devices`, `user_roles` | Bitta foydalanuvchi bir nechta kirish usuli va rolga ega |
| Katalog | `artists`, `labels`, `label_members`, `label_artists` (ruxsatlar bilan), `albums`, `tracks`, `track_credits`, `genres`, `moods` | Trek egasi: artist yoki leybl |
| Media | `media_assets` (asl fayl, HLS variantlari, muqovalar), `lyrics` (oddiy va LRC), `videos`, `ringtones` | Fayllar R2’da, bazada faqat yo’l va metama’lumot |
| Moderatsiya | `moderation_items`, `moderation_decisions`, `reports` (shikoyatlar) | Har bir qaror va sababi saqlanadi |
| Kutubxona | `likes`, `playlists`, `playlist_tracks`, `follows` (artistlarga), `play_history`, `downloads` (offline) |  |
| Ijtimoiy | `comments`, `comment_likes`, `shares`, `notifications` |  |
| Tinglash hisobi | `play_events` (har bir tinglash: foydalanuvchi, trek, davomiylik, manba, qurilma) | Oylar bo’yicha bo’lingan (partitioned), royalti va statistika manbai |
| Shartnomalar | `contract_templates`, `contract_versions`, `contract_signatures` (IP, qurilma, SMS tasdiq, xesh, PDF) |  |
| Obuna va to’lov | `plans`, `plan_prices`, `subscriptions`, `subscription_members` (Duo, Oila), `payments`, `payment_methods`, `promo_codes` | Har bir provayder uchun tranzaksiya ID’si |
| Reklama | `ad_campaigns`, `ad_creatives`, `ad_impressions`, `ad_clicks` |  |
| Royalti | `royalty_periods`, `royalty_statements`, `payouts`, `payout_requests` | Oylik hisob-kitob natijasi |
| Tizim | `settings` (kalit-qiymat), `audit_logs`, `sms_logs`, `feature_flags` | Admin sozlamalari shu yerda |

Statistika uchun kunlik yig’ma jadvallar (`daily_track_stats`, `daily_artist_stats`) har kecha `play_events`’dan hisoblanadi, shunda kabinetlardagi grafiklar tez ochiladi. Foydalanuvchilar ko’payganda `play_events` ClickHouse’ga ko’chiriladi.

## Infratuzilma: server, Docker, storage va backup

Ilova va ma’lumotlar bazasi afzal.cloud’dagi (O’zbekiston) serverlarda Docker’da ishlaydi. Media fayllar Cloudflare R2’da, ularning zaxira nusxasi boshqa provayderda (S3), backup’lar ikkala joyda saqlanadi.

**Serverlar (boshlang’ich taklif)**

| Server | Quvvat | Nima ishlaydi |
| --- | --- | --- |
| App | 8 vCPU, 16 GB RAM, 160 GB NVMe | Traefik, API, web va kabinetlar, Redis, Meilisearch |
| DB | 4 vCPU, 16 GB RAM, 300 GB NVMe | PostgreSQL, PgBouncer, backup agenti |
| Worker | 8 vCPU, 16 GB RAM, 200 GB NVMe | FFmpeg transkodlash, navbatdagi vazifalar, royalti hisob-kitobi |

Boshida uchalasini bitta kuchli serverda (16 vCPU, 32 GB RAM) ishlatsa ham bo’ladi; Docker Compose tuzilmasi keyin ajratishga tayyor bo’ladi. Aniq tarif afzal.cloud narxlari bilan solishtirib tanlanadi.

**Docker Compose xizmatlari:** `traefik` (HTTPS va domenlar), `api`, `worker`, `web`, `studio` (artist va leybl), `admin`, `postgres`, `pgbouncer`, `redis`, `meilisearch`, `backup`, `prometheus`, `grafana`, `loki`, `uptime-kuma`. Lokal ishlab chiqish uchun R2 o’rniga `minio`.

**Storage (R2 bucket’lar)**

| Bucket | Mazmuni | Kirish |
| --- | --- | --- |
| `zornavo-originals` | Yuklangan asl audio va video | Yopiq, faqat worker |
| `zornavo-media` | HLS segmentlari, muqovalar, avatarlar, previewlar | `cdn.zornavo.com` orqali, imzolangan havolalar |
| `zornavo-uploads` | Vaqtinchalik yuklashlar (7 kundan keyin o’chadi) | Imzolangan yuklash havolalari |
| `zornavo-backups` | DB backup’lari, shartnoma PDF’lari | Yopiq, faqat backup agenti |

R2’da tashqariga uzatish (egress) bepul, shuning uchun streaming xarajati asosan saqlash hajmiga bog’liq.

**Backup**

- PostgreSQL: WAL-G bilan uzluksiz WAL arxivi (istalgan daqiqaga qaytarish) va har kecha to’liq nusxa; R2 va S3’ga.
- Saqlash muddati: kunlik 14 kun, haftalik 8 hafta, oylik 12 oy.
- Media: `zornavo-originals` har kuni S3’ga (yoki Backblaze B2’ga) nusxalanadi; HLS fayllar asl fayldan qayta yaratiladi, shuning uchun ular nusxalanmaydi.
- Redis va Meilisearch qayta tiklanadigan ma’lumot, alohida backup kerak emas.
- Backup’lar shifrlanadi; har oy avtomatik tiklash sinovi bo’sh serverda o’tkaziladi va natijasi Telegram’ga yuboriladi.

**CI/CD va kuzatuv**

- GitHub Actions: har bir PR’da testlar va lint; `main`’ga qo’shilganda Docker image’lar yig’iladi va serverga avtomatik deploy qilinadi. Mobil build’lar EAS (Expo) orqali.
- Monitoring: Prometheus + Grafana (yuklama, xatolar, tinglashlar), Loki (loglar), Sentry (ilova xatolari), Uptime Kuma (saytlar ishlayaptimi); ogohlantirishlar Telegram’ga.
- Muhitlar: `local`, `staging`, `production`.

## Xavfsizlik va qonunchilik

Shaxsiy ma’lumotlar O’zbekistondagi serverda saqlanadi, kontent shifrlangan holda uzatiladi, har bir muhim harakat jurnalga yoziladi. Quyidagi huquqiy masalalar ishga tushirishdan oldin yurist bilan tekshirilishi kerak.

**Texnik xavfsizlik**

- Autentifikatsiya: qisqa muddatli access token (15 daqiqa) va yangilanadigan refresh token; adminlar uchun 2FA ixtiyoriy; muhim amallar (pul, huquqlar, kalitlar) parol yoki kod bilan qayta tasdiqlanadi.
- SMS kodlar: 5 daqiqa amal qiladi, raqam va IP bo’yicha urinishlar cheklanadi (SMS-bombing’ga qarshi).
- API: so’rovlar chastotasi cheklovi, kiruvchi ma’lumotlarni sxema bo’yicha tekshirish, CORS faqat Zornavo domenlariga.
- Frontend: XSS’ga qarshi barcha matnlar ekranlanadi (shablondagi `innerHTML` muammosi takrorlanmaydi), Content Security Policy.
- Parollar argon2 bilan xeshlanadi; maxfiy kalitlar faqat server muhit o’zgaruvchilarida.
- Audio: imzolangan qisqa muddatli havolalar, AES bilan shifrlangan HLS, offline fayllar qurilmada shifrlangan.
- Cloudflare: DDoS himoyasi va WAF.

**Qonunchilik (tekshirish kerak)**

- **Shaxsiy ma’lumotlar to’g’risidagi qonun:** O’zbekiston fuqarolarining shaxsiy ma’lumotlari O’zbekistondagi serverlarda saqlanishi va ma’lumotlar bazasi davlat reestrida ro’yxatdan o’tkazilishi talab qilinadi. Arxitektura shunga mos: foydalanuvchi ma’lumotlari afzal.cloud’da, R2’da faqat media.
- **Mualliflik huquqi:** yuklovchi shartnomada huquq egasi ekanini tasdiqlaydi; huquq egasi shikoyati bo’yicha kontentni olib tashlash tartibi bo’ladi.
- **Elektron imzo:** SMS tasdiqli kelishuvning yuridik kuchi yurist bilan tekshiriladi; zarur bo’lsa E-IMZO tezroq ulanadi.
- **To’lovlar va soliq:** obuna sotish uchun yuridik shaxs, fiskal cheklar, san’atkorlarga to’lovlarda soliq ushlash tartibi.
- **App Store va Google Play:** ilova ichida raqamli obuna sotish qoidalari, yosh reytingi va 18+ kontent filtri talablari.
- Foydalanuvchi shartnomasi va maxfiylik siyosati 4 tilda.

## Bosqichli reja

Ish beshta bosqichda olib boriladi. Har bosqichda backend, web, kabinetlar, mobil va infra parallel yo’nalishlarda alohida agentlar tomonidan quriladi; umumiy API turlari (`packages/shared`) ular orasidagi kelishuv vazifasini bajaradi. Muddatlar sana bilan belgilanmagan: har bosqich oxirida natija ko’rsatiladi va keyingisi tasdiqlanadi.

1. **Poydevor**
   - Monorepo (pnpm + Turborepo), Docker Compose, CI/CD, staging server.
   - Ma’lumotlar bazasi sxemasi, API skeleti, auth: telefon + SMS (Eskiz, Playmobile, onlinegroup), email, Google, Telegram.
   - Zornavo brend-kiti va umumiy UI komponentlar (web va mobil).
   - Backup va monitoring birinchi kundan.
2. **MVP: tinglash va yuklash**
   - Katalog, yuklash, FFmpeg transkodlash, moderatsiya navbati.
   - Web pleyer (shablon dizayni asosida), qidiruv (Meilisearch), kutubxona, pleylistlar, layklar, tarix, artistlarga obuna.
   - Mobil ilova: asosiy ekranlar, fonda tinglash, qulflangan ekran boshqaruvi.
   - Artist kabineti: ariza, yuklash, asosiy statistika, SMS bilan shartnoma imzolash. Leybl kabineti: san’atkorlarni qo’shish va ular nomidan yuklash.
   - Admin panel: moderatsiya, katalog, foydalanuvchilar, san’atkor arizalari, sozlamalar, audit.
   - Yakunda: yopiq beta sinov, keyin App Store va Google Play’ga chiqish.
3. **To’liq tajriba**
   - Qo’shiq matnlari (oddiy va sinxron), izohlar, ulashish (Telegram, Instagram Stories), push bildirishnomalar.
   - Tavsiyalar, radio, kayfiyat pleylistlari, chartlar, to’plamlar.
   - Videolar (yuklash va YouTube), ringtonlar, “E” belgisi va filtr, 4 til to’liq.
   - Offline yuklab olish (hozircha hamma uchun yoki faqat Premium uchun yoqiladigan qilib).
4. **Monetizatsiya**
   - Tariflar (Individual, Duo, Oila), Click, Payme, Uzum, xalqaro karta adapterlari, promo-kodlar.
   - Reklama: banner, video, pleyerdagi muqova reklamasi, admin kampaniyalari.
   - Royalti: oylik pro-rata hisob-kitob, kabinetlarda hisobotlar, chiqarib olish.
   - Boshlash sharti: yuridik shaxs, to’lov tizimlari bilan shartnomalar, yurist tasdig’i.
5. **Kengayish**
   - `adv.zornavo.com`, E-IMZO, lossless (Hi-Fi), Talaba tarifi, do’stlar faolligi lentasi.
   - Android Auto, CarPlay, qurilmalar orasida boshqaruv (Connect), Wrapped.
   - Statistikani ClickHouse’ga ko’chirish, audio barmoq izi bilan dublikatlarni aniqlash.

## Ochiq savollar va tayyorlash kerak bo’lganlar

Poydevor bosqichi uchun quyidagi hisoblar va qarorlar kerak; qolganlari keyingi bosqichlarga qadar hal qilinsa bo’ladi.

**Poydevor uchun kerak**

- [ ] Cloudflare R2’ni yoqish va 4 ta bucket ochish (`zornavo-originals`, `zornavo-media`, `zornavo-uploads`, `zornavo-backups`)
- [ ] Backup uchun ikkinchi provayder: AWS S3 yoki Backblaze B2 hisobi
- [ ] afzal.cloud’da staging server (yoki bitta 16 vCPU, 32 GB RAM server)
- [ ] SMS provayderlar API kalitlari: Eskiz, Playmobile, sms.onlinegroup.uz
- [ ] Google OAuth ilovasi va Telegram bot (Telegram orqali kirish uchun)
- [ ] GitHub repozitoriyada Actions va server uchun deploy kalitlari

**Keyingi bosqichlar uchun**

- [ ] Apple Developer (yillik 99 USD) va Google Play Console (bir martalik 25 USD) hisoblari
- [ ] Yuridik shaxs va bank hisobi (to’lovlar va royalti uchun)
- [ ] Click, Payme, Uzum va xalqaro karta ekvayring shartnomalari
- [ ] Yurist bilan: shaxsiy ma’lumotlar reestri, SMS imzoning kuchi, foydalanuvchi va san’atkor shartnomalari

**Ochiq qarorlar**

- Platforma ulushi pro-rata hisobda necha foiz bo’ladi (jahon amaliyotida taxminan 30%)?
- Premium narxlari va sinov muddati.
- Boshida offline yuklab olish hamma uchun ochiqmi, yoki faqat Premium yoqilgandan keyinmi?
- Ishga tushirishda katalog qayerdan to’ldiriladi: birinchi san’atkorlar bilan kelishuvlar va admin yuklashlari.
- Logo: shablondagi belgini qayta ishlash yoki yangi logo.
