/**
 * Mock katalog: design/sado-template/data.js mazmuni asosida (Zornavo uchun moslashtirilgan).
 * Qo'shiq matnlari namunaviy (original emas) va faqat interfeysni sinash uchun.
 */
import type { Locale } from '@zornavo/shared';
import { normalizeApostrophes } from '../../search/translit';

const u = (prefix: string, n: number) =>
  `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const ids = {
  artist: (n: number) => u('a', n),
  album: (n: number) => u('b', n),
  track: (n: number) => u('c', n),
  playlist: (n: number) => u('d', n),
  user: (n: number) => u('e', n),
};
const t = (s: string) => normalizeApostrophes(s);

export interface SeedArtist {
  n: number;
  name: string;
  slug: string;
  followers: number;
  monthlyListeners: number;
  bio: Record<'uz' | 'ru' | 'en', string>;
}
export interface SeedAlbum {
  n: number;
  title: string;
  artist: number;
  type: 'single' | 'ep' | 'album';
  releaseDate: string;
  genre: string;
  label: string | null;
}
export interface SeedTrack {
  n: number;
  title: string;
  artists: number[];
  album: number;
  durationSec: number;
  explicit: boolean;
  plays: number;
  likes: number;
  genre: string;
  lyrics?: 'synced' | 'plain';
  lyricsKey?: string;
}

export const ARTISTS: SeedArtist[] = [
  {
    n: 1,
    name: 'Shohruhxon',
    slug: 'shohruhxon',
    followers: 2_500_000,
    monthlyListeners: 890_000,
    bio: {
      uz: t("O'zbekistonning eng mashhur pop san'atkorlaridan biri. Sahnada yigirma yildan ortiq."),
      ru: 'Один из самых популярных поп-исполнителей Узбекистана. На сцене более двадцати лет.',
      en: "One of Uzbekistan's most popular pop artists, on stage for over twenty years.",
    },
  },
  {
    n: 2,
    name: 'Yulduz Usmonova',
    slug: 'yulduz-usmonova',
    followers: 3_200_000,
    monthlyListeners: 1_200_000,
    bio: {
      uz: t("O'zbek estradasining yulduzi, o'nlab albomlar muallifi."),
      ru: 'Звезда узбекской эстрады, автор десятков альбомов.',
      en: 'A star of Uzbek estrada with dozens of albums.',
    },
  },
  {
    n: 3,
    name: 'Konsta',
    slug: 'konsta',
    followers: 890_000,
    monthlyListeners: 450_000,
    bio: {
      uz: t("O'zbek hip-hopining yetakchisi. Haqiqiy hislar va chuqur ma'no."),
      ru: 'Лидер узбекского хип-хопа. Настоящие чувства и глубокий смысл.',
      en: 'A leading voice of Uzbek hip-hop. Real feelings, deep meaning.',
    },
  },
  {
    n: 4,
    name: 'Rayhon',
    slug: 'rayhon',
    followers: 1_800_000,
    monthlyListeners: 670_000,
    bio: {
      uz: t("Pop va R&B uslubida ijod qiluvchi san'atkor."),
      ru: 'Исполнительница в стиле поп и R&B.',
      en: 'Pop and R&B artist.',
    },
  },
  {
    n: 5,
    name: 'Tohir Sodiqov',
    slug: 'tohir-sodiqov',
    followers: 4_500_000,
    monthlyListeners: 1_500_000,
    bio: {
      uz: t('Afsonaviy o\'zbek san\'atkori, "Yalla" ansamblining asoschisi.'),
      ru: 'Легендарный узбекский артист, основатель ансамбля «Ялла».',
      en: 'Legendary Uzbek artist, founder of the Yalla ensemble.',
    },
  },
  {
    n: 6,
    name: 'Munisa Rizayeva',
    slug: 'munisa-rizayeva',
    followers: 1_200_000,
    monthlyListeners: 520_000,
    bio: {
      uz: t('Yangi avlod pop yulduzi.'),
      ru: 'Поп-звезда нового поколения.',
      en: 'A new-generation pop star.',
    },
  },
  {
    n: 7,
    name: "Shohjahon Jo'rayev",
    slug: 'shohjahon-jorayev',
    followers: 2_800_000,
    monthlyListeners: 980_000,
    bio: {
      uz: t("O'zbek maqom san'atining ustasi."),
      ru: 'Мастер узбекского макома.',
      en: 'A master of Uzbek maqom.',
    },
  },
  {
    n: 8,
    name: 'Ozoda Nursaidova',
    slug: 'ozoda-nursaidova',
    followers: 950_000,
    monthlyListeners: 380_000,
    bio: {
      uz: t("Zamonaviy pop san'atkori."),
      ru: 'Современная поп-исполнительница.',
      en: 'Contemporary pop artist.',
    },
  },
  {
    n: 9,
    name: "Sherali Jo'rayev",
    slug: 'sherali-jorayev',
    followers: 3_800_000,
    monthlyListeners: 1_100_000,
    bio: {
      uz: t('Xalq artisti, maqom va baxshichilik ustasi.'),
      ru: 'Народный артист, мастер макома.',
      en: "People's Artist, a master of maqom.",
    },
  },
].map((a) => ({ ...a, name: t(a.name) }));

export const GENRES: Array<{
  id: string;
  slug: string;
  colors: [string, string];
  name: Record<Locale, string>;
}> = [
  {
    id: 'milliy-pop',
    slug: 'milliy-pop',
    colors: ['#eab308', '#c2410c'],
    name: {
      'uz-Latn': 'Milliy pop',
      'uz-Cyrl': 'Миллий поп',
      ru: 'Национальный поп',
      en: 'Uzbek Pop',
    },
  },
  {
    id: 'maqom',
    slug: 'maqom',
    colors: ['#10b981', '#0d9488'],
    name: { 'uz-Latn': 'Maqom', 'uz-Cyrl': 'Мақом', ru: 'Маком', en: 'Maqom' },
  },
  {
    id: 'hip-hop',
    slug: 'hip-hop',
    colors: ['#475569', '#1e293b'],
    name: { 'uz-Latn': 'Hip-hop', 'uz-Cyrl': 'Хип-хоп', ru: 'Хип-хоп', en: 'Hip-Hop' },
  },
  {
    id: 'raqsbop',
    slug: 'raqsbop',
    colors: ['#ec4899', '#f43f5e'],
    name: { 'uz-Latn': 'Raqsbop', 'uz-Cyrl': 'Рақсбоп', ru: 'Танцевальная', en: 'Dance' },
  },
  {
    id: 'retro',
    slug: 'retro',
    colors: ['#3b82f6', '#4f46e5'],
    name: {
      'uz-Latn': 'Retro xitlar',
      'uz-Cyrl': 'Ретро хитлар',
      ru: 'Ретро-хиты',
      en: 'Retro Hits',
    },
  },
  {
    id: 'jazz',
    slug: 'jazz',
    colors: ['#8b5cf6', '#6d28d9'],
    name: {
      'uz-Latn': 'Jaz va blyuz',
      'uz-Cyrl': 'Жаз ва блюз',
      ru: 'Джаз и блюз',
      en: 'Jazz & Blues',
    },
  },
  {
    id: 'toy',
    slug: 'toy',
    colors: ['#ef4444', '#ea580c'],
    name: { 'uz-Latn': 'Toʻybop', 'uz-Cyrl': 'Тўйбоп', ru: 'Свадебные', en: 'Wedding' },
  },
  {
    id: 'sokin',
    slug: 'sokin',
    colors: ['#14b8a6', '#06b6d4'],
    name: {
      'uz-Latn': 'Sokin taronalar',
      'uz-Cyrl': 'Сокин тароналар',
      ru: 'Спокойная музыка',
      en: 'Chill',
    },
  },
  {
    id: 'estrada',
    slug: 'estrada',
    colors: ['#f59e0b', '#d97706'],
    name: { 'uz-Latn': 'Estrada', 'uz-Cyrl': 'Эстрада', ru: 'Эстрада', en: 'Estrada' },
  },
  {
    id: 'rok',
    slug: 'rok',
    colors: ['#52525b', '#18181b'],
    name: { 'uz-Latn': 'Rok', 'uz-Cyrl': 'Рок', ru: 'Рок', en: 'Rock' },
  },
];

export const ALBUMS: SeedAlbum[] = [
  {
    n: 1,
    title: 'Odamlar nima deydi',
    artist: 3,
    type: 'album',
    releaseDate: '2026-12-12',
    genre: 'hip-hop',
    label: 'ZoʻrNavo Records',
  },
  {
    n: 2,
    title: "Yomg'ir",
    artist: 1,
    type: 'album',
    releaseDate: '2026-11-21',
    genre: 'milliy-pop',
    label: null,
  },
  {
    n: 3,
    title: 'Bolalar',
    artist: 5,
    type: 'album',
    releaseDate: '2026-06-02',
    genre: 'retro',
    label: 'Yalla',
  },
  {
    n: 4,
    title: 'Boringga shukr',
    artist: 6,
    type: 'single',
    releaseDate: '2026-12-05',
    genre: 'milliy-pop',
    label: null,
  },
  {
    n: 5,
    title: 'Xitlar',
    artist: 2,
    type: 'album',
    releaseDate: '2026-03-14',
    genre: 'estrada',
    label: null,
  },
  {
    n: 6,
    title: 'Klassika',
    artist: 7,
    type: 'ep',
    releaseDate: '2026-09-01',
    genre: 'maqom',
    label: null,
  },
  {
    n: 7,
    title: 'Unutmoq',
    artist: 4,
    type: 'single',
    releaseDate: '2026-12-15',
    genre: 'milliy-pop',
    label: null,
  },
  {
    n: 8,
    title: 'Muhabbat',
    artist: 8,
    type: 'album',
    releaseDate: '2026-10-28',
    genre: 'milliy-pop',
    label: null,
  },
  {
    n: 9,
    title: 'Klassik',
    artist: 9,
    type: 'album',
    releaseDate: '2025-07-10',
    genre: 'maqom',
    label: null,
  },
  {
    n: 10,
    title: 'Sevgi',
    artist: 4,
    type: 'ep',
    releaseDate: '2026-11-05',
    genre: 'milliy-pop',
    label: null,
  },
  {
    n: 11,
    title: 'Bahor',
    artist: 6,
    type: 'ep',
    releaseDate: '2026-12-08',
    genre: 'raqsbop',
    label: null,
  },
].map((a) => ({ ...a, title: t(a.title) }) as SeedAlbum);

export const TRACKS: SeedTrack[] = [
  {
    n: 1,
    title: 'Ona',
    artists: [3],
    album: 1,
    durationSec: 222,
    explicit: false,
    plays: 2_450_000,
    likes: 45_200,
    genre: 'hip-hop',
    lyrics: 'synced',
    lyricsKey: 'ona',
  },
  {
    n: 2,
    title: "Yomg'ir",
    artists: [1],
    album: 2,
    durationSec: 195,
    explicit: false,
    plays: 5_800_000,
    likes: 120_500,
    genre: 'milliy-pop',
    lyrics: 'synced',
    lyricsKey: 'yomgir',
  },
  {
    n: 3,
    title: 'Malikam',
    artists: [5],
    album: 3,
    durationSec: 245,
    explicit: false,
    plays: 8_900_000,
    likes: 234_000,
    genre: 'retro',
    lyrics: 'plain',
    lyricsKey: 'malikam',
  },
  {
    n: 4,
    title: 'Boringga shukr',
    artists: [6],
    album: 4,
    durationSec: 210,
    explicit: false,
    plays: 3_200_000,
    likes: 89_000,
    genre: 'milliy-pop',
    lyrics: 'synced',
    lyricsKey: 'shukr',
  },
  {
    n: 5,
    title: 'Qora atirgullar',
    artists: [2],
    album: 5,
    durationSec: 252,
    explicit: false,
    plays: 12_500_000,
    likes: 456_000,
    genre: 'estrada',
  },
  {
    n: 6,
    title: 'Majnun',
    artists: [7],
    album: 6,
    durationSec: 310,
    explicit: false,
    plays: 7_800_000,
    likes: 345_000,
    genre: 'maqom',
  },
  {
    n: 7,
    title: 'Kelibdi',
    artists: [5],
    album: 3,
    durationSec: 235,
    explicit: false,
    plays: 6_700_000,
    likes: 234_500,
    genre: 'retro',
  },
  {
    n: 8,
    title: 'Unutmoq',
    artists: [4],
    album: 7,
    durationSec: 202,
    explicit: false,
    plays: 4_500_000,
    likes: 98_000,
    genre: 'milliy-pop',
    lyrics: 'synced',
    lyricsKey: 'unutmoq',
  },
  {
    n: 9,
    title: 'Maftun',
    artists: [8],
    album: 8,
    durationSec: 258,
    explicit: false,
    plays: 3_900_000,
    likes: 87_000,
    genre: 'milliy-pop',
  },
  {
    n: 10,
    title: 'Sanam',
    artists: [9],
    album: 9,
    durationSec: 345,
    explicit: false,
    plays: 9_200_000,
    likes: 412_000,
    genre: 'maqom',
  },
  {
    n: 11,
    title: 'Qizaloq',
    artists: [1],
    album: 2,
    durationSec: 228,
    explicit: false,
    plays: 4_100_000,
    likes: 156_000,
    genre: 'milliy-pop',
  },
  {
    n: 12,
    title: "Ey do'stim",
    artists: [3, 4],
    album: 1,
    durationSec: 242,
    explicit: true,
    plays: 1_890_000,
    likes: 67_000,
    genre: 'hip-hop',
    lyrics: 'synced',
    lyricsKey: 'dostim',
  },
  {
    n: 13,
    title: 'Sevgi',
    artists: [4],
    album: 10,
    durationSec: 215,
    explicit: false,
    plays: 5_600_000,
    likes: 198_000,
    genre: 'milliy-pop',
  },
  {
    n: 14,
    title: 'Ayriliq',
    artists: [2],
    album: 5,
    durationSec: 268,
    explicit: false,
    plays: 8_900_000,
    likes: 367_000,
    genre: 'estrada',
  },
  {
    n: 15,
    title: 'Bahor',
    artists: [6],
    album: 11,
    durationSec: 198,
    explicit: false,
    plays: 2_800_000,
    likes: 76_000,
    genre: 'raqsbop',
  },
  {
    n: 16,
    title: "Ko'chalar gapiradi",
    artists: [3],
    album: 1,
    durationSec: 201,
    explicit: true,
    plays: 1_240_000,
    likes: 41_000,
    genre: 'hip-hop',
  },
  {
    n: 17,
    title: "Tungi Toshkent ko'chalarida yolg'iz",
    artists: [3],
    album: 1,
    durationSec: 236,
    explicit: false,
    plays: 980_000,
    likes: 33_400,
    genre: 'hip-hop',
  },
  {
    n: 18,
    title: 'Bulutlar',
    artists: [1],
    album: 2,
    durationSec: 214,
    explicit: false,
    plays: 2_300_000,
    likes: 81_000,
    genre: 'milliy-pop',
  },
  {
    n: 19,
    title: 'Bahor kelar',
    artists: [6, 8],
    album: 11,
    durationSec: 189,
    explicit: false,
    plays: 1_700_000,
    likes: 52_000,
    genre: 'raqsbop',
  },
  {
    n: 20,
    title: 'Navoiy gʻazali',
    artists: [7],
    album: 6,
    durationSec: 402,
    explicit: false,
    plays: 3_100_000,
    likes: 140_000,
    genre: 'maqom',
  },
].map((x) => ({ ...x, title: t(x.title) }) as SeedTrack);

export const COLLECTIONS = [
  {
    n: 101,
    cover: 'collection-1',
    title: t('Ertalabki kayfiyat'),
    description: t('Kunni yaxshi boshlash uchun yengil taronalar'),
    tracks: [4, 15, 19, 8, 13, 2],
  },
  {
    n: 102,
    cover: 'collection-2',
    title: t('Tungi sayr'),
    description: t('Tungi shahar boʻylab haydash uchun'),
    tracks: [17, 1, 16, 12, 18],
  },
  {
    n: 103,
    cover: 'collection-3',
    title: t('Sport zal'),
    description: t('Mashgʻulot paytida kuch beradigan treklar'),
    tracks: [12, 16, 15, 19, 4],
  },
  {
    n: 104,
    cover: 'collection-4',
    title: t('Romantik kecha'),
    description: t('Ikki kishi uchun'),
    tracks: [13, 9, 8, 2, 11],
  },
  {
    n: 105,
    cover: 'collection-5',
    title: t('Yoz xitlari 2026'),
    description: t('Yilning eng issiq treklari'),
    tracks: [15, 4, 19, 11, 2, 13],
  },
  {
    n: 106,
    cover: 'collection-6',
    title: t('Maqom durdonalari'),
    description: t('Mumtoz musiqa sevuvchilar uchun'),
    tracks: [6, 10, 20],
  },
];

/** Namunaviy matnlar. timeMs — sinxron qatorlar uchun (demo audio ~40 soniya). */
export const LYRICS: Record<string, string[]> = {
  ona: [
    'Onam, tongda uygʻotgan ovozing',
    'Hali ham quloqlarimda jaranglaydi',
    'Uzoq yoʻllar meni qayga eltmasin',
    'Qalbim doim ostonangga qaytadi',
    '…',
    'Duolaring — yoʻlimdagi chiroq',
    'Mehring — eng sokin boshpana',
    'Har qadamda seni eslayman, onam',
    'Sen borsan — dunyo menga keng',
    '…',
  ],
  yomgir: [
    'Derazamga yomgʻir urilar sekin',
    'Shahar chiroqlari xira tortar',
    'Sen ketgan kun ham shunday edi',
    'Osmon ham mendek yigʻlar edi',
    '…',
    'Yomgʻir, yomgʻir, olib ket gʻamni',
    'Yuvib ket koʻchalardan izlarni',
    'Ertaga quyosh chiqsa agar',
    'Unutarman balki bu kunlarni',
  ],
  shukr: [
    'Boringga shukr, yoʻgʻingga sabr',
    'Hayot oʻzi bir sinov ekan',
    'Kulib turgan har bir tongda',
    'Yangi umid, yangi kun bor ekan',
    '…',
    'Boringga shukr deyman har kun',
    'Yuragimda nur bor, sevinch bor',
    'Kecha emas, bugun muhim',
    'Ertangi kunga ishonchim bor',
  ],
  unutmoq: [
    'Unutmoq oson emas ekan',
    'Har bir koʻcha seni eslatar',
    'Telefonda eski xabarlar',
    'Hali ham yuragimni yondirar',
    '…',
    'Unutaman, deb aytgandim',
    'Lekin tunlar uzun-uzun',
    'Sening ismingni pichirlab',
    'Uxlab qolaman har tun',
  ],
  dostim: [
    'Ey doʻstim, eslaysanmi oʻsha kunlar',
    'Mahallada toʻp tepib yurgan tunlar',
    'Hech narsamiz yoʻq edi, lekin baxtli edik',
    'Orzular katta, choʻntaklar boʻsh edi',
    '…',
    'Endi har kim oʻz yoʻlida',
    'Lekin doʻstlik hamon qalbda',
    'Qoʻngʻiroq qil, bir choy ichamiz',
    'Eski kunlarni yana eslaymiz',
  ],
  malikam: [
    'Malikam, koʻzlaring yulduzdek',
    'Tunni yoritar nur sochib',
    'Seni koʻrgan kunim bilaman',
    'Yuragim qoldi senga tushib',
    '',
    'Malikam, malikam',
    'Sen mening ilk muhabbatim',
    'Malikam, malikam',
    'Sen mening baxtu davlatim',
  ],
};
export const LYRICS_STEP_MS = 4000;

export { MOCK_EMAIL_TOKEN, MOCK_OTP_CODE } from './constants';

export const PREMIERE = {
  album: 1,
  tagline: {
    'uz-Latn': '“Odamlar nima deydi?”',
    'uz-Cyrl': '«Одамлар нима дейди?»',
    ru: '«Что скажут люди?»',
    en: '“What will people say?”',
  },
  description: {
    'uz-Latn': t(
      "Haqiqiy hislar, chuqur ma'no va zamonaviy ohanglar. Yangi albomni birinchilardan bo'lib tinglang.",
    ),
    'uz-Cyrl':
      'Ҳақиқий ҳислар, чуқур маъно ва замонавий оҳанглар. Янги албомни биринчилардан бўлиб тингланг.',
    ru: 'Настоящие чувства, глубокий смысл и современное звучание. Слушайте новый альбом одними из первых.',
    en: 'Real feelings, deep meaning and a modern sound. Be among the first to hear the new album.',
  } as Record<Locale, string>,
};
