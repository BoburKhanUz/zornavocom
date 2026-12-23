/** `listener` nomlar maydoni: chartlar, janr/kayfiyat sahifalari, obunalar, ilova yangilash, skip limiti. */
const uzLatn = {
  update: {
    softTitle: 'Yangi versiya chiqdi',
    softBody: 'ZoʻrNavo {{version}} — yangiliklar va tuzatishlar bilan.',
    softBodyNoVersion: 'ZoʻrNavoʻning yangi versiyasi yangiliklar va tuzatishlar bilan.',
    action: 'Yangilash',
    later: 'Keyinroq',
    forceTitle: 'Ilovani yangilang',
    forceBody: 'Bu versiya endi qoʻllab-quvvatlanmaydi. Tinglashni davom ettirish uchun ZoʻrNavoʻni yangilang.',
    forceStoreIos: 'App Store orqali yangilash',
    forceStoreAndroid: 'Google Play orqali yangilash',
    currentVersion: 'Joriy versiya: {{version}}',
    openFailed: 'Doʻkonni ochib boʻlmadi. Ilovani doʻkondan qoʻlda yangilang.',
  },
  maintenance: {
    title: 'Texnik ishlar',
    fallback: 'Hozir texnik ishlar olib borilmoqda — baʼzi imkoniyatlar vaqtincha ishlamasligi mumkin.',
  },
  skip: {
    limitReached: 'Oʻtkazib yuborish limiti tugadi. {{minutes}} daqiqadan keyin yana urinib koʻring.',
    limitReachedSoon: 'Oʻtkazib yuborish limiti tugadi. Birozdan keyin yana urinib koʻring.',
    premium: 'Premium',
  },
  browse: {
    charts: 'Chartlar',
    chartsHint: 'Eng koʻp tinglanganlar',
    moods: 'Kayfiyatlar',
    moodsHint: 'Kayfiyatga mos musiqa',
    allGenres: 'Barcha janrlar',
  },
  charts: {
    title: 'Chartlar',
    daily: 'Kunlik',
    weekly: 'Haftalik',
    monthly: 'Oylik',
    updated: 'Yangilandi: {{date}}',
    empty: 'Chart hali tayyor emas',
    emptyHint: 'Tinglashlar yigʻilgach chart shu yerda paydo boʻladi.',
    new: 'Yangi',
    up: '{{count}} pogʻona yuqoriga',
    down: '{{count}} pogʻona pastga',
    same: 'Oʻzgarishsiz',
    unavailable: 'Chartlar hozircha mavjud emas',
  },
  genre: {
    title: 'Janrlar',
    overline: 'Janr',
    topTracks: 'Top treklar',
    albums: 'Albomlar',
    artists: 'Sanʼatkorlar',
    playlists: 'Pleylistlar',
    empty: 'Bu janrda hali musiqa yoʻq',
  },
  mood: {
    title: 'Kayfiyatlar',
    overline: 'Kayfiyat',
    tracks: 'Treklar',
    playlists: 'Pleylistlar',
    empty: 'Bu kayfiyat uchun hali musiqa yoʻq',
    unavailable: 'Kayfiyatlar hozircha mavjud emas',
  },
  follows: {
    title: 'Obunalar',
    subtitle_one: '{{count}} ta sanʼatkor',
    subtitle_other: '{{count}} ta sanʼatkor',
    empty: 'Hali hech kimga obuna boʻlmagansiz',
    emptyHint: 'Sanʼatkor sahifasida “Obuna boʻlish”ni bosing — yangi relizlar haqida xabar beramiz.',
  },
  history: {
    clearFailed: 'Tarixni tozalab boʻlmadi. Internetni tekshiring.',
  },
};

export default uzLatn;
export type ListenerTranslation = typeof uzLatn;
