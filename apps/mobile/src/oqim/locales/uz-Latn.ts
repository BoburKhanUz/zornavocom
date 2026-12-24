/** Oqim ("Mening to‘lqinim") tarjimalari — i18next `oqim` nomlar maydoni. Web: apps/web/src/messages → `oqim`. */
const uzLatn = {
  "title": "Mening toʻlqinim",
  "short": "Toʻlqinim",
  "subtitle": "Shaxsiy cheksiz oqim — bir bosishda",
  "play": "Mening toʻlqinimni boshlash",
  "pause": "Pauza",
  "resume": "Davom ettirish",
  "tune": "Sozlash",
  "playingNow": "Hozir toʻlqinda",
  "summaryDefault": "Siz uchun aralash",
  "settingsTitle": "Toʻlqinni sozlash",
  "settingsHint": "Har bir guruh ixtiyoriy — tanlov saqlanadi.",
  "groups": {
    "activity": "Mashgʻulot",
    "familiarity": "Tanishlik",
    "mood": "Kayfiyat",
    "language": "Til"
  },
  "activity": {
    "wake_up": "Uygʻonish",
    "commute": "Yoʻlda",
    "focus": "Ish/Oʻqish",
    "workout": "Sport",
    "relax": "Dam olish",
    "sleep": "Uyqu",
    "celebration": "Bayram/Toʻy"
  },
  "familiarity": {
    "familiar": "Tanish",
    "mixed": "Aralash",
    "discover": "Kashfiyot",
    "popular": "Mashhur"
  },
  "mood": {
    "energetic": "Energik",
    "happy": "Quvnoq",
    "calm": "Sokin",
    "sad": "Gʻamgin",
    "romantic": "Romantik"
  },
  "language": {
    "uz": "Oʻzbekcha",
    "ru": "Ruscha",
    "foreign": "Xorijiy",
    "instrumental": "Soʻzsiz"
  },
  "any": "Farqi yoʻq",
  "apply": "Tinglash",
  "reset": "Tozalash",
  "relaxed": "Mos trek kam edi — filtrlar yumshatildi: {{groups}}",
  "noMatch": "Bu sozlamalarga mos trek topilmadi",
  "noMatchHint": "Filtrlarni kamaytirib koʻring yoki tozalang.",
  "locked": "Premium bilan",
  "lockedHint": "Shaxsiy cheksiz oqim Premium obunada ochiladi.",
  "lockedTune": "Sozlash, \"Yoqmadi\" va \"Kamroq\" — Premium bilan",
  "getPremium": "Premium olish",
  "dislike": "Yoqmadi",
  "less": "Bu oqimda kamroq",
  "dislikedToast": "Bu trek endi tavsiya qilinmaydi",
  "lessToast": "Bunday treklar kamroq boʻladi",
  "startError": "Toʻlqinni boshlab boʻlmadi",
  "seedSource": "Toʻlqin: {{title}}",
  "fromTrack": "Shu trekdan toʻlqin",
  "fromArtist": "Artistdan toʻlqin",
  "fromAlbum": "Albomdan toʻlqin",
  "waveUpsell": "Premium bilan toʻlqin sizni oʻrganadi",
  "fromTrackHint": "Shunga oʻxshash treklardan cheksiz oqim",
  "fromTrackActive": "Toʻlqin davom etmoqda",
  "fromTrackStarted": "Toʻlqin boshlandi: «{{title}}»",
  "actionsLabel": "Toʻlqin amallari",
  "palette": {
    "default": "Oltin oqim",
    "wake_up": "Tong shafagʻi",
    "commute": "Shahar chiroqlari",
    "focus": "Sokin firuza",
    "workout": "Olovli oltin",
    "relax": "Bogʻ salqini",
    "sleep": "Tungi indigo",
    "celebration": "Oltin va qirmizi"
  },
  "preview": "Natijaviy kayfiyat",
  "next": "Keyingi trek",
  "quickActivity": "Mashgʻulotni tez tanlash"
};

export default uzLatn;
export type OqimTranslation = typeof uzLatn;
