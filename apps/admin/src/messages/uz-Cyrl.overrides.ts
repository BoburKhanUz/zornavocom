/**
 * uz-Cyrl qo'lda tuzatishlari: avtomatik transliteratsiya noto'g'ri chiqaradigan joylar.
 * Kalit — lug'at yo'li ('a.b.c'), qiymat — to'g'ri kirill matni. Qo'shgandan keyin: `pnpm --filter @zornavo/admin i18n:cyrl`.
 */
export const cyrlOverrides: Record<string, string> = {
  // Kalendar hafta kunlari — ikki harfli qisqartma (transliteratsiya "Ch" → "Ч" qiladi)
  'common.weekdaysShort': 'Ду,Се,Чо,Па,Жу,Ша,Як',
  // CSV ustun nomlari va qiymatlari — lotincha qoladi
  'import.csvHint':
    'Устунлар: release_title, artist, track_title, isrc, genre, language, explicit, release_date, audio_file, cover_file',
  'import.issues.language': 'Тил: uz, ru, en, tg, kk, tr ёки other',
  'import.issues.date_format': 'Сана YYYY-MM-DD форматида бўлсин',
  'import.issues.boolean': 'true/false бўлиши керак',
  'xTable.hint':
    'Папка номларидан санъаткор, релиз ва қўшиқ номлари олинади. Кейин файлни юклаб олиб, Excel’да тузатишингиз мумкин.',
  'xShare.taxModes.vat_included': 'ҚҚС (нарх ичида)',
  // Mehmonlarga kirish: domen, API kodi, SEO atamalari va do'kon nomlari lotincha qoladi
  'settings.guestAccess.intro':
    'Ўчирилса, аккаунтга кирмаган фойдаланувчи шу клиентда ҳеч нарсани кўра олмайди: бош саҳифа, қидирув, чартлар, артист, альбом, плейлист, трек ва эрта тинглаш саҳифалари ёпилади. Фақат кириш ва рўйхатдан ўтиш, парол ёки кодни тиклаш ҳамда ҳуқуқий ҳужжатлар (оферта, махфийлик) очиқ қолади. API ҳам меҳмонга «LOGIN_REQUIRED» қайтаради. Кирган фойдаланувчилар учун ҳеч нарса ўзгармайди.',
  'settings.guestAccess.web': 'Веб-сайт',
  'settings.guestAccess.webHint': 'zornavo.com — браузер орқали тингловчилар',
  'settings.guestAccess.mobileHint': 'iOS ва Android иловаси',
  'settings.guestAccess.seoNote':
    'Веб-сайт ёпилса: каталог саҳифалари қидирув тизимларида индексланмайди (noindex, sitemap’да фақат ҳуқуқий саҳифалар қолади). Улашилган ҳаволалар (артист, трек, эрта тинглаш) аввал кириш саҳифасини очади ва киргандан кейин ўша саҳифага қайтаради; ижтимоий тармоқлардаги олдиндан кўриниш ишламайди.',
  'settings.guestAccess.storeNote':
    'Мобил илова ёпилса: App Store ва Google Play кўриб чиқиши учун демо аккаунт (логин ва код) ариза изоҳида кўрсатилиши шарт — Apple киришсиз кўриб бўлмайдиган иловани демо аккаунтсиз рад этиши мумкин. Илова фақат кириш экранини кўрсатади, ҳаволалар киргандан кейин очилади.',
};
