import type { DeepStrings } from '../locales/types';
import type { ListenerTranslation } from './uz-Latn';

const uzCyrl: DeepStrings<ListenerTranslation> = {
  update: {
    softTitle: 'Янги версия чиқди',
    softBody: 'ZoʻrNavo {{version}} — янгиликлар ва тузатишлар билан.',
    softBodyNoVersion: 'ZoʻrNavo’нинг янги версияси янгиликлар ва тузатишлар билан.',
    action: 'Янгилаш',
    later: 'Кейинроқ',
    forceTitle: 'Иловани янгиланг',
    forceBody: 'Бу версия энди қўллаб-қувватланмайди. Тинглашни давом эттириш учун ZoʻrNavo’ни янгиланг.',
    forceStoreIos: 'App Store орқали янгилаш',
    forceStoreAndroid: 'Google Play орқали янгилаш',
    currentVersion: 'Жорий версия: {{version}}',
    openFailed: 'Дўконни очиб бўлмади. Иловани дўкондан қўлда янгиланг.',
  },
  maintenance: {
    title: 'Техник ишлар',
    fallback: 'Ҳозир техник ишлар олиб борилмоқда — баъзи имкониятлар вақтинча ишламаслиги мумкин.',
  },
  skip: {
    limitReached: 'Ўтказиб юбориш лимити тугади. {{minutes}} дақиқадан кейин яна уриниб кўринг.',
    limitReachedSoon: 'Ўтказиб юбориш лимити тугади. Бироздан кейин яна уриниб кўринг.',
    premium: 'Premium',
  },
  browse: {
    charts: 'Чартлар',
    chartsHint: 'Энг кўп тингланганлар',
    moods: 'Кайфиятлар',
    moodsHint: 'Кайфиятга мос мусиқа',
    allGenres: 'Барча жанрлар',
  },
  charts: {
    title: 'Чартлар',
    daily: 'Кунлик',
    weekly: 'Ҳафталик',
    monthly: 'Ойлик',
    updated: 'Янгиланди: {{date}}',
    empty: 'Чарт ҳали тайёр эмас',
    emptyHint: 'Тинглашлар йиғилгач чарт шу ерда пайдо бўлади.',
    new: 'Янги',
    up: '{{count}} поғона юқорига',
    down: '{{count}} поғона пастга',
    same: 'Ўзгаришсиз',
    unavailable: 'Чартлар ҳозирча мавжуд эмас',
  },
  genre: {
    title: 'Жанрлар',
    overline: 'Жанр',
    topTracks: 'Топ треклар',
    albums: 'Альбомлар',
    artists: 'Санъаткорлар',
    playlists: 'Плейлистлар',
    empty: 'Бу жанрда ҳали мусиқа йўқ',
  },
  mood: {
    title: 'Кайфиятлар',
    overline: 'Кайфият',
    tracks: 'Треклар',
    playlists: 'Плейлистлар',
    empty: 'Бу кайфият учун ҳали мусиқа йўқ',
    unavailable: 'Кайфиятлар ҳозирча мавжуд эмас',
  },
  follows: {
    title: 'Обуналар',
    subtitle_one: '{{count}} та санъаткор',
    subtitle_other: '{{count}} та санъаткор',
    empty: 'Ҳали ҳеч кимга обуна бўлмагансиз',
    emptyHint: 'Санъаткор саҳифасида “Обуна бўлиш”ни босинг — янги релизлар ҳақида хабар берамиз.',
  },
  history: {
    clearFailed: 'Тарихни тозалаб бўлмади. Интернетни текширинг.',
  },
};

export default uzCyrl;
