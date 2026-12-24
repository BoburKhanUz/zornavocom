/** Oqim ("Mening to‘lqinim") tarjimalari — i18next `oqim` nomlar maydoni. Web: apps/web/src/messages → `oqim`. */
const uzLatn = {
  "title": "Mening to‘lqinim",
  "short": "To‘lqinim",
  "subtitle": "Shaxsiy cheksiz oqim — bir bosishda",
  "play": "Mening to‘lqinimni boshlash",
  "pause": "Pauza",
  "resume": "Davom ettirish",
  "tune": "Sozlash",
  "playingNow": "Hozir to‘lqinda",
  "summaryDefault": "Siz uchun aralash",
  "settingsTitle": "To‘lqinni sozlash",
  "settingsHint": "Har bir guruh ixtiyoriy — tanlov saqlanadi.",
  "groups": {
    "activity": "Mashg‘ulot",
    "familiarity": "Tanishlik",
    "mood": "Kayfiyat",
    "language": "Til"
  },
  "activity": {
    "wake_up": "Uyg‘onish",
    "commute": "Yo‘lda",
    "focus": "Ish/O‘qish",
    "workout": "Sport",
    "relax": "Dam olish",
    "sleep": "Uyqu",
    "celebration": "Bayram/To‘y"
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
    "sad": "G‘amgin",
    "romantic": "Romantik"
  },
  "language": {
    "uz": "O‘zbekcha",
    "ru": "Ruscha",
    "foreign": "Xorijiy",
    "instrumental": "So‘zsiz"
  },
  "any": "Farqi yo‘q",
  "apply": "Tinglash",
  "reset": "Tozalash",
  "relaxed": "Mos trek kam edi — filtrlar yumshatildi: {{groups}}",
  "noMatch": "Bu sozlamalarga mos trek topilmadi",
  "noMatchHint": "Filtrlarni kamaytirib ko‘ring yoki tozalang.",
  "locked": "Premium bilan",
  "lockedHint": "Shaxsiy cheksiz oqim Premium obunada ochiladi.",
  "lockedTune": "Sozlash, \"Yoqmadi\" va \"Kamroq\" — Premium bilan",
  "getPremium": "Premium olish",
  "dislike": "Yoqmadi",
  "less": "Bu oqimda kamroq",
  "dislikedToast": "Bu trek endi tavsiya qilinmaydi",
  "lessToast": "Bunday treklar kamroq bo‘ladi",
  "startError": "To‘lqinni boshlab bo‘lmadi",
  "seedSource": "To‘lqin: {{title}}",
  "fromTrack": "Shu trekdan to‘lqin",
  "fromArtist": "Artistdan to‘lqin",
  "fromAlbum": "Albomdan to‘lqin",
  "waveUpsell": "Premium bilan to‘lqin sizni o‘rganadi",
  "fromTrackHint": "Shunga o‘xshash treklardan cheksiz oqim",
  "fromTrackActive": "To‘lqin davom etmoqda",
  "fromTrackStarted": "To‘lqin boshlandi: «{{title}}»",
  "actionsLabel": "To‘lqin amallari",
  "palette": {
    "default": "Oltin oqim",
    "wake_up": "Tong shafag‘i",
    "commute": "Shahar chiroqlari",
    "focus": "Sokin firuza",
    "workout": "Olovli oltin",
    "relax": "Bog‘ salqini",
    "sleep": "Tungi indigo",
    "celebration": "Oltin va qirmizi"
  },
  "preview": "Natijaviy kayfiyat",
  "next": "Keyingi trek",
  "quickActivity": "Mashg‘ulotni tez tanlash"
};

export default uzLatn;
export type OqimTranslation = typeof uzLatn;
