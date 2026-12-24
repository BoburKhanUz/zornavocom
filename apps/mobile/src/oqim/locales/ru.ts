/** Oqim ("Mening to‘lqinim") tarjimalari — i18next `oqim` nomlar maydoni. Web: apps/web/src/messages → `oqim`. */
import type { OqimTranslation } from './uz-Latn';

const ru: OqimTranslation = {
  "title": "Моя волна",
  "short": "Тўлқиним",
  "subtitle": "Ваш личный бесконечный поток",
  "play": "Запустить «Мою волну»",
  "pause": "Пауза",
  "resume": "Продолжить",
  "tune": "Настроить",
  "playingNow": "Сейчас в потоке",
  "summaryDefault": "Микс для вас",
  "settingsTitle": "Настройка потока",
  "settingsHint": "Каждая группа необязательна — выбор сохраняется.",
  "groups": {
    "activity": "Занятие",
    "familiarity": "Знакомость",
    "mood": "Настроение",
    "language": "Язык"
  },
  "activity": {
    "wake_up": "Пробуждение",
    "commute": "В дороге",
    "focus": "Работа/учёба",
    "workout": "Спорт",
    "relax": "Отдых",
    "sleep": "Сон",
    "celebration": "Праздник/той"
  },
  "familiarity": {
    "familiar": "Знакомое",
    "mixed": "Смешанное",
    "discover": "Открытия",
    "popular": "Популярное"
  },
  "mood": {
    "energetic": "Энергичное",
    "happy": "Весёлое",
    "calm": "Спокойное",
    "sad": "Грустное",
    "romantic": "Романтичное"
  },
  "language": {
    "uz": "Узбекский",
    "ru": "Русский",
    "foreign": "Зарубежное",
    "instrumental": "Без слов"
  },
  "any": "Неважно",
  "apply": "Слушать",
  "reset": "Сбросить",
  "relaxed": "Подходящих треков мало — фильтры ослаблены: {{groups}}",
  "noMatch": "По этим настройкам треков не нашлось",
  "noMatchHint": "Уберите часть фильтров или сбросьте их.",
  "locked": "С Premium",
  "lockedHint": "Личный бесконечный поток доступен по подписке Premium.",
  "lockedTune": "Настройка, «Не нравится» и «Реже» — с Premium",
  "getPremium": "Оформить Premium",
  "dislike": "Не нравится",
  "less": "Реже в этом потоке",
  "dislikedToast": "Этот трек больше не будет рекомендоваться",
  "lessToast": "Таких треков станет меньше",
  "startError": "Не удалось запустить поток",
  "seedSource": "Волна: {{title}}",
  "fromTrack": "Запустить волну по треку",
  "fromArtist": "Запустить волну по артисту",
  "fromAlbum": "Запустить волну по альбому",
  "waveUpsell": "С Premium волна изучает ваш вкус",
  "fromTrackHint": "Бесконечный поток похожих треков",
  "fromTrackActive": "Волна продолжается",
  "fromTrackStarted": "Волна запущена: «{{title}}»",
  "actionsLabel": "Действия потока",
  "palette": {
    "default": "Золотой поток",
    "wake_up": "Рассвет",
    "commute": "Огни города",
    "focus": "Спокойная бирюза",
    "workout": "Огненное золото",
    "relax": "Садовая прохлада",
    "sleep": "Ночной индиго",
    "celebration": "Золото и багрянец"
  },
  "preview": "Итоговое настроение",
  "next": "Следующий трек",
  "quickActivity": "Быстрый выбор занятия"
};

export default ru;
