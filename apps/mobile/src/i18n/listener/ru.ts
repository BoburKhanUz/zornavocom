import type { DeepStrings } from '../locales/types';
import type { ListenerTranslation } from './uz-Latn';

const ru: DeepStrings<ListenerTranslation> = {
  update: {
    softTitle: 'Вышла новая версия',
    softBody: 'ZoʻrNavo {{version}} — с новыми функциями и исправлениями.',
    softBodyNoVersion: 'Новая версия ZoʻrNavo с новыми функциями и исправлениями.',
    action: 'Обновить',
    later: 'Позже',
    forceTitle: 'Обновите приложение',
    forceBody: 'Эта версия больше не поддерживается. Чтобы продолжить слушать музыку, обновите ZoʻrNavo.',
    forceStoreIos: 'Обновить в App Store',
    forceStoreAndroid: 'Обновить в Google Play',
    currentVersion: 'Текущая версия: {{version}}',
    openFailed: 'Не удалось открыть магазин. Обновите приложение вручную.',
  },
  maintenance: {
    title: 'Технические работы',
    fallback: 'Сейчас идут технические работы — некоторые функции могут временно не работать.',
  },
  skip: {
    limitReached: 'Лимит пропусков исчерпан. Попробуйте снова через {{minutes}} мин.',
    limitReachedSoon: 'Лимит пропусков исчерпан. Попробуйте чуть позже.',
    premium: 'Premium',
  },
  browse: {
    charts: 'Чарты',
    chartsHint: 'Самое популярное',
    moods: 'Настроения',
    moodsHint: 'Музыка под настроение',
    allGenres: 'Все жанры',
  },
  charts: {
    title: 'Чарты',
    daily: 'За день',
    weekly: 'За неделю',
    monthly: 'За месяц',
    updated: 'Обновлено: {{date}}',
    empty: 'Чарт ещё не готов',
    emptyHint: 'Чарт появится здесь, когда накопятся прослушивания.',
    new: 'Новинка',
    up: 'Вверх на {{count}}',
    down: 'Вниз на {{count}}',
    same: 'Без изменений',
    unavailable: 'Чарты пока недоступны',
  },
  genre: {
    title: 'Жанры',
    overline: 'Жанр',
    topTracks: 'Топ треков',
    albums: 'Альбомы',
    artists: 'Исполнители',
    playlists: 'Плейлисты',
    empty: 'В этом жанре пока нет музыки',
  },
  mood: {
    title: 'Настроения',
    overline: 'Настроение',
    tracks: 'Треки',
    playlists: 'Плейлисты',
    empty: 'Для этого настроения пока нет музыки',
    unavailable: 'Настроения пока недоступны',
  },
  follows: {
    title: 'Подписки',
    subtitle_one: '{{count}} исполнитель',
    subtitle_few: '{{count}} исполнителя',
    subtitle_many: '{{count}} исполнителей',
    subtitle_other: '{{count}} исполнителя',
    empty: 'Вы пока ни на кого не подписаны',
    emptyHint: 'Нажмите «Подписаться» на странице исполнителя — мы сообщим о новых релизах.',
  },
  history: {
    clearFailed: 'Не удалось очистить историю. Проверьте интернет.',
  },
};

export default ru;
