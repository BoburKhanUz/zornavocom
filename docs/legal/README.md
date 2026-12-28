# ZoʻrNavo — huquqiy hujjatlar (NAMUNA)

> **NAMUNA — yurist tomonidan koʻrib chiqilishi shart.** Bu papkadagi barcha matnlar namunaviy loyihalar boʻlib, yuridik maslahat emas. Ular Oʻzbekiston qonunchiligi (lex.uz, 2026-yil dekabr holatiga) va mahsulot faktlari (`docs/SPEC.md`, `docs/DB.md`, `docs/SECURITY.md`) asosida original tarzda yozilgan; boshqa platformalar (Spotify, Apple Music, Yandex Music, VK Music, Payme/Uzum/Mover.uz ofertalari) faqat tuzilma namunasi sifatida koʻrib chiqilgan, matn koʻchirilmagan. Ishga tushirishdan oldin litsenziyaga ega yurist tekshirishi va `[...]` joylarni toʻldirishi shart.

Tillar: `*.uz.md` — oʻzbek (lotin, asosiy), `*.ru.md` — rus. Oʻzbek (kirill) va ingliz versiyalari yurist tasdiqlagan oʻzbek matnidan keyin tayyorlanadi (kirill — avtomatik transliteratsiya + tekshiruv).

## 1. Hujjatlar roʻyxati

| Fayl | Hujjat | Kim uchun | Mahsulotda qayerda koʻrsatiladi | `contract_templates.code` / `audience` | Imzo turi |
| --- | --- | --- | --- | --- | --- |
| `terms-of-service.{uz,ru}.md` | Foydalanish shartlari (ommaviy oferta) | Tinglovchilar | Web futer `/terms`; roʻyxatdan oʻtish shaklidagi rozilik (`apps/web/src/components/auth/auth-form.tsx`, `t.rich('terms')`); mobil ilova sozlamalari → Huquqiy | `terms_of_use` / `listener` | “Roziman” belgisi (`requiresSignature=false`) |
| `privacy-policy.{uz,ru}.md` | Maxfiylik siyosati | Barcha foydalanuvchilar | `/privacy`; roʻyxatdan oʻtishda rozilik; kabinetlar va admin futerida | `privacy_policy` / `listener` | “Roziman” belgisi |
| `cookie-policy.{uz,ru}.md` | Cookie siyosati | Sayt tashrifchilari | `/cookies`; futer; kelajakda cookie banneri | `cookie_policy` / `listener` | Imzo yoʻq (maʼlumot uchun) |
| `artist-agreement.{uz,ru}.md` | Sanʼatkor bilan tarqatish va litsenziya shartnomasi | Sanʼatkorlar | artist.zornavo.com → Shartnomalar (`contract_versions`, imzo `contract_signatures`, PDF) | `artist_distribution` / `artist` | “Roziman” + SMS kod (keyin E-IMZO) |
| `label-agreement.{uz,ru}.md` | Leybl bilan tarqatish va litsenziya shartnomasi | Leybllar | leybl.zornavo.com → Shartnomalar | `label_distribution` / `label` | “Roziman” + SMS kod; E-IMZO tavsiya |
| `copyright-policy.{uz,ru}.md` | Mualliflik huquqi siyosati (notice-and-takedown) | Huquq egalari, yuklovchilar | `/copyright`; trek menyusidagi “Mualliflik huquqi boʻyicha shikoyat” | `copyright_policy` / `listener` | — |
| `community-guidelines.{uz,ru}.md` | Hamjamiyat qoidalari | Tinglovchilar, sanʼatkorlar | `/community-guidelines`; izoh yozishdan oldin havola; shikoyat oynasi | `community_guidelines` / `listener` | — |
| `advertising-policy.{uz,ru}.md` | Reklama siyosati | Reklama beruvchilar | Keyingi bosqich: `adv.zornavo.com`; hozircha reklama shartnomasiga ilova | `advertising_policy` / `advertiser` | Shartnoma bilan |

**Texnik eslatma (kod oʻzgartirilmagan).** Shartnoma matnlari `contract_version_texts.body` (Markdown, `locale` boʻyicha, `sha256` bilan) ga yuklanadi. Hujjat yangilanganda yangi `contract_versions` qatori yaratiladi; `requiresResign=true` boʻlsa, sanʼatkor/leybl qayta imzolaydi. Webʼda `/terms`, `/privacy`, `/cookies`, `/copyright`, `/community-guidelines` sahifalari hali yaratilmagan boʻlishi mumkin (auth formasi `/terms` va `/privacy` ga havola beradi) — alohida vazifa. Hujjatlardagi “30 kun oldin xabar berish” talabi (“Elektron tijorat toʻgʻrisida”gi Qonun, 13²-modda) `contract_versions.effectiveAt` ni `publishedAt + 30 kun` dan erta qoʻymaslikni bildiradi.

## 2. Tekshirilgan huquqiy manbalar (lex.uz)

Quyidagi maʼlumotlar 2026-12-22 sanasida lex.uz sahifalaridan olingan (rasmiy boʻlmagan rus tarjimasi; rasmiy matn — oʻzbek tilida).

| Hujjat | Raqam va sana | Havola | Ishlatilgan moddalar (tekshirilgan) |
| --- | --- | --- | --- |
| “Shaxsga doir maʼlumotlar toʻgʻrisida”gi Qonun | ZRU-547, 02.07.2019 | https://lex.uz/docs/4396428 | 8 (vakolatli organ — Vazirlar Mahkamasi huzuridagi Davlat personallashtirish markazi, davlat reyestri), 15 (chegaralararo uzatish), 17 (yoʻq qilish asoslari), 20 (reyestrda roʻyxatdan oʻtish — xabardor qilish tartibi), 21 (rozilik; voyaga yetmaganlar uchun ota-ona roziligi; rozilikni qaytarib olish), 25 (maxsus maʼlumotlar), 27¹ (saqlash va qayta ishlashning maxsus shartlari), 30 (subyekt huquqlari), 31 (egasi va operatorning majburiyatlari, yoʻq qilish) |
| ↳ 27¹-moddaning yangi tahriri | ZRU-1125, 26.03.2026 (27.03.2026 dan kuchda) | https://lex.uz/docs/4396428 (modda ostidagi izoh) | Majburiy lokalizatsiya endi faqat biometrik, genetik maʼlumotlar va Oʻzbekistonda faoliyat yurituvchi telekommunikatsiya operatorlari foydalanuvchilari maʼlumotlariga taalluqli; boshqa maʼlumotlar adekvat davlat / standart shartnoma shartlari / xalqaro standart sharti bilan chet elda saqlanishi mumkin. Adekvat davlatlar roʻyxatini Vazirlar Mahkamasi belgilaydi |
| Fuqarolik kodeksi (birinchi qism) | 21.12.1995 | https://lex.uz/docs/111181 | 22 (toʻliq muomala layoqati — 18 yosh), 27 (14–18 yoshlilar layoqati — faqat sarlavha tekshirildi), 358 (ommaviy shartnoma), 360 (qoʻshilish shartnomasi), 365 (shartnoma tuzilgan payt), 366 (shartnoma shakli), 367 (oferta), 369 (ofertaga taklif. Ommaviy oferta), 370 (aksept) — **faqat sarlavhalar tekshirildi**, matn sahifada toʻliq ochilmadi |
| “Elektron tijorat toʻgʻrisida”gi Qonun (yangi tahrir) | ZRU-792, 29.09.2022 (31.12.2022 dan) | https://lex.uz/ru/docs/6213428 | 14 (shartnoma tuzishga umumiy talablar; SMS, Face-ID kabi elektron tasdiqlash usullari rozilikni ifodalasa va imzolovchini identifikatsiya qilsa imzo sifatida tan olinadi), 16 (oferta), 19 (shartnoma tuzish tartibi, harakat bilan aksept), 20 (raqamli mahsulotlar — obuna, kirish), 27 (xaridorga pulni qaytarish — sarlavha), **13²** (raqamli striming xizmati operatorining huquq va majburiyatlari) |
| ↳ 13¹ va 13²-moddalar | ZRU-1173, 10.09.2026 (12.12.2026 dan kuchda) | https://lex.uz/ru/docs/6213428 | Striming operatori: foydalanish qoidalarini oʻzi belgilash va moderatsiya qilish huquqi; mualliflik huquqiga rioya etish, taqiqlangan kontentni toʻxtatish, maʼlumotlar maxfiyligi, toʻlov xavfsizligi, shikoyatlarni koʻrib chiqish, **tavsiya algoritmlari shaffofligi**, sharhlarni saqlash, qoidalar va ofertani eʼlon qilish; qoidalar oʻzgarishi haqida **kamida 30 kun oldin** eʼlon qilish |
| “Elektron raqamli imzo toʻgʻrisida”gi Qonun | ZRU-793, 12.10.2022 (14.01.2023 dan) | https://lex.uz/ru/docs/6234906 | 3 (atamalar — faqat ERI), 4 (ERI va qoʻlda qoʻyilgan imzoning tengligi shartlari). “Oddiy elektron imzo” tushunchasi **yoʻq** |
| “Elektron hujjat aylanishi toʻgʻrisida”gi Qonun | 611-II, 29.04.2004 | https://lex.uz/ru/docs/165074 | 5 (elektron hujjat — ERI bilan tasdiqlangan), 6 (rekvizitlar), 7 (qogʻoz hujjat bilan teng yuridik kuch), 16 (saqlash) |
| “Mualliflik huquqi va turdosh huquqlar toʻgʻrisida”gi Qonun | ZRU-42, 20.07.2006 | https://lex.uz/ru/docs/1023494 | 3 (atamalar, “hamma uchun ochiq qilish”), 19 (muallifning mulkiy huquqlari), 38 (mualliflik shartnomasi; noeksklyuziv huquqlar), 39 (shartnoma shartlari: foydalanish usullari, haq; hudud koʻrsatilmasa — Oʻzbekiston; muddat koʻrsatilmasa — 5 yildan keyin bekor qilish mumkin), 47 (ijrochi huquqlari), 50 (fonogramma tayyorlovchisi huquqlari), 61, 65 (javobgarlik, himoya usullari). Oxirgi oʻzgartirish — ZRU-709, 20.08.2021. Axborot vositachilari javobgarligi haqida alohida modda **topilmadi** |
| “Isteʼmolchilarning huquqlarini himoya qilish toʻgʻrisida”gi Qonun | 221-I, 26.04.1996 (oxirgi tahrir 19.01.2026) | https://lex.uz/ru/docs/14643 | 4–7 (axborot olish huquqi), 18 (10 kun ichida almashtirish — tovarlar), 19 (xizmat sifatsiz koʻrsatilganda), 21 (isteʼmolchi huquqlarini cheklovchi shartlar haqiqiy emas), **28¹** (axborot tizimlari orqali sotish — shartnomadan oldingi maʼlumot, qaytarish, kechiktirilgan har kun uchun 1% penya; ZRU-746, 18.01.2022 bilan qoʻshilgan), **29** (sud himoyasi: isteʼmolchi yashash joyi boʻyicha daʼvo, davlat bojidan ozodlik) |
| “Reklama toʻgʻrisida”gi Qonun (yangi tahrir) | ZRU-776, 07.06.2022 | https://lex.uz/ru/docs/6052633 | 5 (atamalar: notoʻgʻri, yashirin, noetik reklama), 12–15 (reklama beruvchi va tarqatuvchi majburiyatlari, 3 yil saqlash), 16 (asosiy talablar), 17 (voyaga yetmaganlarni himoya qilish), 18 (reklamani identifikatsiya qilish), 31 (Internetdagi reklama — faqat sarlavha), 34–46 (alohida tovarlar). Oxirgi oʻzgarish — ZRU-1187, 10.11.2026 |
| “Bolalarni ularning sogʻligʻiga zarar yetkazuvchi axborotdan himoya qilish toʻgʻrisida”gi Qonun | ZRU-444, 08.09.2017 | https://lex.uz/ru/docs/3333805 | 4 (axborot mahsuloti — Internet ham), 17 (yosh toifalari: 0+, 7+, 12+, 16+, 18+ va belgilar) |
| “Axborotlashtirish toʻgʻrisida”gi Qonun | 560-II, 11.12.2003 | https://lex.uz/docs/82956 | Faqat mavjudligi va raqami tekshirildi (axborot resurslari va tizimlarini himoya qilish) — moddalar hujjatlarda keltirilmagan |
| Shaxsga doir maʼlumotlar bazalari davlat reyestri | VM qarori №71, 08.02.2020 (maʼmuriy reglament) | https://pd.gov.uz ; https://lex.uz/docs/4732190 (ikkilamchi manba orqali) | Roʻyxatdan oʻtish — pd.gov.uz, id.gov.uz orqali kirish. **Qarorning matni bevosita tekshirilmadi** |

### Tekshirib boʻlmaganlar / ochiq qolganlar

- Fuqarolik kodeksi 358, 360, 365–370 va 27-moddalarning **matni** (faqat sarlavhalar tasdiqlandi).
- “Elektron tijorat toʻgʻrisida”gi Qonunning 27-moddasi matni (pulni qaytarish) — sahifada koʻrinmadi.
- “Reklama toʻgʻrisida”gi Qonunning 31-moddasi (Internet reklamasi) matni.
- Raqamli obuna uchun pul qaytarishning aniq qonuniy qoidasi (Isteʼmolchilar huquqlari toʻgʻrisidagi Qonunning 18-moddasi tovarlarga taalluqli).
- Sanʼatkorlarga toʻlovlarda soliq stavkalari (Soliq kodeksi) — tekshirilmadi.
- Mualliflik huquqini jamoaviy boshqaruvchi tashkilot va uning tariflari — tekshirilmadi.
- Til toʻgʻrisidagi qonunning reklama va ommaviy ofertaga talablari — tekshirilmadi.
- Shaxsga doir maʼlumotlar sizib chiqishi haqida xabar berish muddati — tekshirilmadi.
- ZRU-792 va ZRU-793 ga 13.07.2026 dagi ZRU-1158 kiritgan oʻzgarishlar (maxsus huquqiy rejimlar) — loyiha uchun ahamiyati baholanmadi.

## 3. Yurist va egasi toʻldirishi kerak boʻlgan qarorlar (checklist)

**Kompaniya maʼlumotlari**
- [ ] Yuridik shaxs nomi, tashkiliy-huquqiy shakli, STIR, yuridik va pochta manzili, bank rekvizitlari, direktor.
- [ ] Aloqa manzillari: support@, privacy@, copyright@, legal@, ads@ — haqiqiy qutilar ochilsin.
- [ ] Shaxsga doir maʼlumotlarni himoya qilish boʻyicha masʼul shaxs (DPO) — F.I.Sh., aloqa.
- [ ] Shaxsga doir maʼlumotlar bazasini davlat reyestrida roʻyxatdan oʻtkazish (pd.gov.uz) va raqamni hujjatlarga yozish.
- [ ] Maʼlumotlar markazi provayderi nomi (afzal.cloud yoki boshqa) va zaxira provayder/hudud.

**Tinglovchilar**
- [ ] Minimal yosh (tavsiya: 14 yoki 16) va ota-ona roziligi mexanizmi (18 yoshgacha); App Store / Google Play yosh reytingi.
- [ ] Hujjatlar ustunlik tili (oʻzbek lotin tavsiya etiladi).
- [ ] Offline qayta tekshirish davri ([30] kun), qurilma va trek limitlari.
- [ ] Premium: pul qaytarish qoidasi ([14] kun, foydalanilmagan boʻlsa), sinov muddati shartlari, narx oshishi haqida xabar muddati, imtiyoz davri (3 kun).
- [ ] Javobgarlik chegarasi ([12] oylik toʻlov) isteʼmolchi huquqlariga zid emasligi.
- [ ] Akkauntni oʻchirishdagi tiklash davri ([30] kun) va izohlar taqdiri (anonimlashtirish yoki oʻchirish).
- [ ] Reklama shaxsiylashtirishning huquqiy asosi (rozilik yoki qonuniy manfaat).
- [ ] App Store / Google Play ichida raqamli obuna sotish talablari.

**Shaxsga doir maʼlumotlar**
- [ ] Shifrlangan zaxira nusxalarni Cloudflare R2 va S3ʼda (chet elda) saqlash 27¹ (ZRU-1125 tahriri) va 15-moddaga mosligi; kerak boʻlsa — Oʻzbekistonda ikkinchi zaxira joyi.
- [ ] Cloudflare CDN orqali IP manzillar tranzitining baholanishi.
- [ ] Sentry/xatolar monitoringi — self-hosted yoki xorijiy; hudud.
- [ ] Saqlash muddatlari: buxgalteriya/soliq ([5] yil), shartnomalar va KYC, audit jurnallari.
- [ ] Maʼlumotlar sizib chiqqanda xabar berish tartibi.

**Sanʼatkor va leybllar**
- [x] Platforma ulushi: standart **30%**; alohida kelishilgan foiz admin paneldagi «Artistlar» sahifasida kiritiladi va shartnomada **[__]%** oʻrniga yoziladi.
- [ ] Ulushni oshirishdan oldin xabar berish muddati (9.3-band: 30 kun).
- [ ] Hisoblangan tinglash chegarasi (30 s), minimal chiqarish summasi, toʻlov muddati, hisobot sanasi, eʼtiroz muddati.
- [ ] Bepul davr uchun royalti siyosati.
- [ ] Soliq ushlash stavkalari (rezident jismoniy shaxs, YaTT, yuridik shaxs, norezident), hisob-faktura va dalolatnoma elektron tartibi.
- [ ] Hudud (butun dunyo yoki tanlangan mamlakatlar), shartnoma muddati, bekor qilish muddatlari.
- [ ] SMS-imzoning B2B litsenziya shartnomasi uchun yetarliligi; leybllar/yuridik shaxslar uchun E-IMZO majburiyligi.
- [ ] Mualliflar (soʻz va musiqa) uchun jamoaviy boshqaruv tashkiloti bilan shartnoma zarurati.
- [ ] Audit shartlari ([24] oy, [5]% chegara).
- [ ] Nizolar uchun sud (iqtisodiy / fuqarolik).

**Mualliflik huquqi va hamjamiyat**
- [ ] Shikoyatlarni koʻrib chiqish muddatlari, qarshi bildirishnoma muddati, takroriy buzuvchi chegarasi (3 ta / 12 oy).
- [ ] Shikoyatchi maʼlumotlarini yuklovchiga berish tartibi.

**Reklama**
- [ ] Toʻliq taqiqlanadigan toifalar (alkogol, tamaki, qimor, siyosiy, kripto) — biznes qarori.
- [ ] Reklama tili talablari.

## 4. English summary

This folder contains **sample** (draft) legal documents for ZoʻrNavo, a music-streaming platform for Uzbekistan. Every file is headed “NAMUNA — yurist tomonidan koʻrib chiqilishi shart” (*sample — must be reviewed by a lawyer*) and has placeholders `[...]` for company requisites and business decisions. Primary language is Uzbek (Latin); Russian versions are full translations.

- **Terms of Service** — public offer under Civil Code art. 369/370 and e-commerce law art. 14/19: account rules, minimum age placeholder (16, parental consent under 18), personal non-commercial streaming licence, encrypted in-app offline listening, prohibited conduct (incl. stream manipulation), user content licence and moderation, recommendation transparency, Premium (Payme/Click/Uzum/cards, token only, fiscal receipts, auto-renewal with one-tap cancel, 3-day grace, trial reminders, 30-day price-change notice, refund rules as placeholders), ads, termination and appeal, liability cap that preserves statutory consumer rights, Uzbek law and courts (consumer may sue at own residence, art. 29 consumer law), 30-day notice of changes (e-commerce law art. 13²).
- **Privacy Policy** — data categories, purposes/legal bases, localisation in Uzbekistan, processors (SMS, payments, Cloudflare CDN/R2, push, OAuth), honest disclosure of encrypted backups on Cloudflare R2/S3 with a lawyer note on art. 27¹ (as amended by ZRU-1125 of 26.03.2026 — mandatory localisation now limited to biometric, genetic and telecom-subscriber data), retention matching `docs/DB.md`, in-app rights (access, correction, export, deletion), children, security, DPO and registry placeholders.
- **Cookie Policy** — lists the real cookies (`zv_at`, `zv_rt`, `zv_csrf`, `NEXT_LOCALE`, `zn_studio_mode`, Cloudflare); no analytics/ad cookies today, opt-in banner if added later.
- **Artist / Label agreements** — non-exclusive licence, territory, warranties, moderation, takedown, pro-rata royalty pool with placeholder platform share, statements, minimum payout, tax withholding placeholders, audit rights, term/termination, data processing; label version adds artist management, multi-label rights per release and staff sub-accounts. Electronic signing via checkbox + SMS code relying on e-commerce law art. 14, with a lawyer note on the e-document law (611-II) and e-signature law (ZRU-793) and a recommendation to use E-IMZO for legal entities.
- **Copyright Policy** (notice, counter-notice, repeat-infringer strikes), **Community Guidelines** (comments, profiles, sanctions, appeals) and **Advertising Policy** (advertising law ZRU-776: truthfulness, labelling, minors, prohibited categories, targeting without personal data).
