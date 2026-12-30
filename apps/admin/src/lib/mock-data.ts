/** Admin panel namuna ma'lumotlari (API tayyor bo'lmaguncha). Barcha matnlar — oddiy matn. */
import {
  BUILTIN_ADMIN_ROLES,
  DEFAULT_ROLE_PERMISSIONS,
  type BuiltinAdminRole,
  type AdCampaign,
  type AdminMe,
  type AdminRole,
  type ApprovalRequest,
  type AuditLogEntry,
  type EditHistoryEntry,
  type FeatureFlag,
  type FraudFlag,
  type Genre,
  type HomeBanner,
  type AdminHomeSectionConfig,
  type ModerationItem,
  type Plan,
  type PlatformSettings,
  type PrivacyRequest,
  type PromoCode,
  type RoyaltyPeriod,
  type SupportTicket,
  type TakedownRequest,
  type Transaction,
} from '@zornavo/shared';

import type { Persona } from './mock-constants';
export { MOCK_TOTP, PERSONAS, type Persona } from './mock-constants';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(42);
const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)]!;
const int = (min: number, max: number) => Math.floor(min + r() * (max - min + 1));
const NOW = Date.UTC(2026, 11, 22, 9, 30);
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const ahead = (min: number) => new Date(NOW + min * 60_000).toISOString();
const id = (p: string, i: number) => `${p}_${String(i).padStart(4, '0')}`;

export const ARTISTS = [
  'Nurafshon',
  'Malika Oydin',
  'Samo Band',
  'Kamron Saidov',
  'Shahzoda',
  'Ulug‘bek Rahmatullayev',
  'Lola Yuldasheva',
  'Jasur Umirov',
  'Rayhon',
  'Ozodbek Nazarbekov',
  'Sevara Nazarxon',
  'Bojalar',
  'Konsta',
  'Yulduz Usmonova',
  'Dilnoza Ismiyaminova',
];
export const TRACKS = [
  'Bahor kuyi',
  'Samarqand tunlari',
  'Yuragim',
  'Sog‘inch',
  'Toshkent oqshomi',
  'Ona',
  'Muhabbat',
  'Yomg‘ir',
  'Oq kaptar',
  'Sen bilan',
  'Orzular',
  'Qora ko‘zlar',
  'Navro‘z',
  'Uzoqda',
  'Bir kun',
  'Chiroylim',
  'Do‘stlarim',
  'Ketma',
  'Yolg‘iz',
  'Yangi kun',
];
const FIRST = [
  'Aziz',
  'Dilshod',
  'Madina',
  'Sardor',
  'Nilufar',
  'Javohir',
  'Gulnoza',
  'Bekzod',
  'Shahnoza',
  'Otabek',
  'Zarina',
  'Rustam',
  'Kamola',
  'Timur',
  'Feruza',
  'Anvar',
];
const LAST = [
  'Karimov',
  'Toshmatova',
  'Rahimov',
  'Aliyeva',
  'Yusupov',
  'Ergasheva',
  'Nazarov',
  'Sobirova',
  'Qodirov',
  'Usmonova',
];
export const REGIONS = [
  'Toshkent sh.',
  'Toshkent vil.',
  'Samarqand',
  'Farg‘ona',
  'Andijon',
  'Namangan',
  'Buxoro',
  'Qashqadaryo',
  'Surxondaryo',
  'Xorazm',
  'Navoiy',
  'Jizzax',
  'Sirdaryo',
  'Qoraqalpog‘iston',
];
const person = () => `${pick(FIRST)} ${pick(LAST)}`;
const phone = () =>
  `+998 ${pick(['90', '91', '93', '94', '97', '99', '33', '88'])} ${int(100, 999)} ${int(10, 99)} ${int(10, 99)}`;

export const ADMIN_ACCOUNTS = [
  {
    id: 'adm_1',
    displayName: 'Akmal Rasulov',
    email: 'akmal@zornavo.com',
    roleIds: ['super_admin'],
  },
  { id: 'adm_2', displayName: 'Diyora Xasanova', email: 'diyora@zornavo.com', roleIds: ['admin'] },
  { id: 'adm_3', displayName: 'Bobur Aliyev', email: 'bobur@zornavo.com', roleIds: ['moderator'] },
  {
    id: 'adm_4',
    displayName: 'Sitora Mirzayeva',
    email: 'sitora@zornavo.com',
    roleIds: ['moderator', 'finance'],
  },
  {
    id: 'adm_5',
    displayName: 'Farrux Jo‘rayev',
    email: 'farrux@zornavo.com',
    roleIds: ['super_admin'],
  },
];

export function mockMe(p: Persona): AdminMe {
  const acc =
    p === 'super_admin'
      ? ADMIN_ACCOUNTS[0]!
      : p === 'admin'
        ? ADMIN_ACCOUNTS[1]!
        : ADMIN_ACCOUNTS[2]!;
  return { ...acc, roleIds: [p], permissions: [...DEFAULT_ROLE_PERMISSIONS[p]], totpEnabled: true };
}

// ---------- Foydalanuvchilar ----------
export interface AdminUserRow {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  plan: 'free' | 'individual' | 'duo' | 'family' | 'student';
  region: string;
  status: 'active' | 'blocked';
  blockedUntil: string | null;
  registeredAt: string;
  lastSeenAt: string;
  roles: string[];
  streams30d: number;
  device: 'android' | 'ios' | 'web';
}
export const users: AdminUserRow[] = Array.from({ length: 64 }, (_, i) => {
  const name = person();
  const blocked = i % 13 === 5;
  return {
    id: id('usr', i + 1),
    name,
    phone: phone(),
    email: i % 3 === 0 ? `${name.split(' ')[0]!.toLowerCase()}${i}@mail.uz` : null,
    plan: pick(['free', 'free', 'free', 'individual', 'family', 'student', 'duo'] as const),
    region: pick(REGIONS),
    status: blocked ? 'blocked' : 'active',
    blockedUntil: blocked ? ahead(int(60, 40000)) : null,
    registeredAt: ago(int(1000, 400000)),
    lastSeenAt: ago(int(1, 20000)),
    roles: i === 0 ? ['listener', 'artist'] : i === 7 ? ['listener', 'label_owner'] : ['listener'],
    streams30d: int(0, 2400),
    device: pick(['android', 'android', 'ios', 'web'] as const),
  };
});

// ---------- Moderatsiya ----------
export const moderationQueue: ModerationItem[] = Array.from({ length: 14 }, (_, i) => {
  const type = (
    ['track', 'track', 'album', 'track', 'profile', 'comment', 'track', 'video'] as const
  )[i % 8]!;
  const artist = ARTISTS[i % ARTISTS.length]!;
  const title =
    type === 'profile'
      ? artist
      : type === 'comment'
        ? `Izoh: “${TRACKS[i]}”`
        : TRACKS[i % TRACKS.length]!;
  return {
    id: id('mod', i + 1),
    type,
    title,
    subtitle: type === 'comment' ? person() : artist,
    submittedBy: artist,
    submittedByUser:
      type === 'comment' ? null : `@${artist.toLowerCase().replace(/[^a-z]+/g, '_')}`,
    releaseType: type === 'album' ? 'single' : null,
    submittedAt: ago(int(5, 1800)),
    priority: i % 5 === 0 ? 'high' : 'normal',
    coverUrl: null,
    audioUrl: type === 'track' || type === 'album' ? 'demo' : null,
    ...(type === 'video' ? { videoUrl: 'demo' } : {}),
    durationSec: type === 'track' ? int(150, 260) : null,
    explicit: i % 6 === 3,
    body:
      type === 'comment'
        ? 'Zo‘r qo‘shiq! Har kuni tinglayman 🔥 <b>bu html emas</b>'
        : type === 'profile'
          ? 'Yangi biografiya: Toshkentlik qo‘shiqchi, 2018-yildan beri sahnada.'
          : null,
    diff:
      type === 'profile' || i % 4 === 1
        ? [
            { field: 'title', before: type === 'profile' ? null : `${title} (demo)`, after: title },
            { field: 'genre', before: 'Pop', after: 'Estrada' },
            { field: 'explicit', before: 'false', after: String(i % 6 === 3) },
          ]
        : [
            { field: 'title', before: null, after: title },
            {
              field: 'genre',
              before: null,
              after: pick(['Pop', 'Estrada', 'Hip-hop', 'Maqom', 'Rok']),
            },
            { field: 'language', before: null, after: 'uz' },
          ],
    checks: [
      {
        code: 'loudness',
        status: i % 7 === 2 ? 'warn' : 'pass',
        detail: i % 7 === 2 ? '-6.1 LUFS — juda baland' : '-14.2 LUFS',
      },
      {
        code: 'fingerprint',
        status: i % 9 === 4 ? 'fail' : 'pass',
        detail: i % 9 === 4 ? '92% mos: “Yuragim” (Shahzoda)' : 'Takroriy yozuv topilmadi',
      },
      {
        code: 'cover',
        status: i % 5 === 3 ? 'warn' : 'pass',
        detail: i % 5 === 3 ? '900×900 — 1000 dan kichik' : '3000×3000 JPG',
      },
      {
        code: 'lyrics_explicit',
        status: i % 6 === 3 ? 'warn' : 'pass',
        detail: i % 6 === 3 ? '18+ so‘zlar aniqlandi' : 'Muammo yo‘q',
      },
    ],
    autoApproveEligible: i % 4 === 0,
  };
});

// ---------- Katalog ----------
export interface CatalogArtist {
  id: string;
  name: string;
  verified: boolean;
  ai: boolean;
  /** San'atkor bir nechta leyblda bo'lishi mumkin */ labels: string[];
  tracks: number;
  listeners: number;
  followers: number;
  status: 'published' | 'taken_down';
  autoApprove: boolean;
  /** Sahifa egasi (hisob nomi); biriktirilmagan boʻlsa null. */ account: string | null;
}
export const catalogArtists: CatalogArtist[] = ARTISTS.map((name, i) => ({
  id: id('art', i + 1),
  name,
  verified: i < 9,
  ai: i === 2,
  labels: [
    ...(i % 4 === 1 || i === 0 ? ['Oltin Nota Records'] : []),
    ...(i % 5 === 2 || i === 0 ? ['Tarona Music'] : []),
  ],
  tracks: int(4, 90),
  listeners: int(2000, 900000),
  followers: int(500, 300000),
  status: i === 13 ? 'taken_down' : 'published',
  autoApprove: i < 4,
  account: i < 5 ? name : null,
}));
export interface CatalogAlbum {
  id: string;
  coverUrl?: string | null;
  title: string;
  artist: string;
  type: 'single' | 'ep' | 'album';
  tracks: number;
  releasedAt: string;
  streams: number;
  status: 'published' | 'scheduled' | 'taken_down';
}
export const catalogAlbums: CatalogAlbum[] = Array.from({ length: 30 }, (_, i) => ({
  id: id('alb', i + 1),
  title: TRACKS[i % TRACKS.length]!,
  artist: ARTISTS[i % ARTISTS.length]!,
  type: pick(['single', 'single', 'ep', 'album'] as const),
  tracks: int(1, 14),
  releasedAt: ago(int(1000, 500000)),
  streams: int(1000, 4_000_000),
  status: i === 3 ? 'scheduled' : i === 17 ? 'taken_down' : 'published',
}));
export interface CatalogTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  /** Tahrirlash sahifasi reliz bo'yicha ochiladi. */ albumId?: string | null;
  genre: string;
  durationSec: number;
  streams: number;
  explicit: boolean;
  /** Trekning o'z belgisi. */ ai: boolean;
  /** Artisti AI — trek belgisiz ham AI ko'rinadi. */ artistAi: boolean;
  isrc: string;
  status: 'published' | 'taken_down';
}
export const catalogTracks: CatalogTrack[] = Array.from({ length: 80 }, (_, i) => ({
  id: id('trk', i + 1),
  title:
    TRACKS[i % TRACKS.length]! + (i >= 20 ? ` ${['(Remix)', '(Akustik)', '', ''][i % 4]}` : ''),
  artist: ARTISTS[i % ARTISTS.length]!,
  album: TRACKS[(i + 3) % TRACKS.length]!,
  albumId: i % 9 === 1 ? null : id('alb', (i % 30) + 1),
  genre: pick(['Pop', 'Estrada', 'Hip-hop', 'Maqom', 'Rok', 'Elektron']),
  durationSec: int(140, 290),
  streams: int(500, 2_500_000),
  explicit: i % 11 === 0,
  ai: i % 13 === 0,
  artistAi: i % ARTISTS.length === 2,
  isrc: `UZ-ZRN-26-${String(i + 1).padStart(5, '0')}`,
  status: i === 33 ? 'taken_down' : 'published',
}));
const g = (
  s: string,
  lat: string,
  cyr: string,
  ru: string,
  en: string,
  n: number,
  active = true,
): Genre => ({
  id: `gen_${s}`,
  slug: s,
  names: { 'uz-Latn': lat, 'uz-Cyrl': cyr, ru, en },
  trackCount: n,
  active,
});
export const genres: Genre[] = [
  g('pop', 'Pop', 'Поп', 'Поп', 'Pop', 4210),
  g('estrada', 'Estrada', 'Эстрада', 'Эстрада', 'Estrada', 3890),
  g('hiphop', 'Hip-hop', 'Ҳип-ҳоп', 'Хип-хоп', 'Hip-hop', 1760),
  g('maqom', 'Maqom', 'Мақом', 'Маком', 'Maqom', 640),
  g('folk', 'Xalq musiqasi', 'Халқ мусиқаси', 'Народная музыка', 'Folk', 1120),
  g('rock', 'Rok', 'Рок', 'Рок', 'Rock', 530),
  g('electronic', 'Elektron', 'Электрон', 'Электронная', 'Electronic', 820),
  g('kids', 'Bolalar uchun', 'Болалар учун', 'Детская', 'Kids', 210, false),
];

export const editHistory: EditHistoryEntry[] = Array.from({ length: 18 }, (_, i) => ({
  id: id('hist', i + 1),
  entityType: pick(['track', 'album', 'artist'] as const),
  entityId: id('trk', i + 1),
  entityTitle: TRACKS[i % TRACKS.length]!,
  actor: pick(ADMIN_ACCOUNTS).displayName,
  at: ago(i * 190 + 12),
  diff: [
    pick([
      {
        field: 'title',
        before: `${TRACKS[i % TRACKS.length]} (original)`,
        after: TRACKS[i % TRACKS.length]!,
      },
      { field: 'genre', before: 'Pop', after: 'Estrada' },
      { field: 'explicit', before: 'false', after: 'true' },
      { field: 'isrc', before: null, after: `UZ-ZRN-26-${String(i + 40).padStart(5, '0')}` },
    ]),
  ],
}));
export interface DuplicatePair {
  id: string;
  similarity: number;
  a: CatalogTrack;
  b: CatalogTrack;
  reason: 'fingerprint' | 'metadata';
}
export const duplicates: DuplicatePair[] = Array.from({ length: 6 }, (_, i) => ({
  id: id('dup', i + 1),
  similarity: [0.98, 0.95, 0.91, 0.88, 0.84, 0.81][i]!,
  a: catalogTracks[i]!,
  b: {
    ...catalogTracks[i]!,
    id: id('trk', 900 + i),
    album: `${catalogTracks[i]!.album} (Deluxe)`,
    streams: int(100, 9000),
  },
  reason: i % 2 ? 'metadata' : 'fingerprint',
}));

// ---------- Muharrirlik ----------
const L = (a: string, b: string, c: string, d: string) => ({
  'uz-Latn': a,
  'uz-Cyrl': b,
  ru: c,
  en: d,
});
export const homeSections: AdminHomeSectionConfig[] = [
  {
    id: 'hs_1',
    type: 'hero_banner',
    title: L('Bannerlar', 'Баннерлар', 'Баннеры', 'Banners'),
    locales: ['uz-Latn', 'uz-Cyrl', 'ru', 'en'],
    visible: true,
    startsAt: null,
    endsAt: null,
  },
  {
    id: 'hs_2',
    type: 'new_releases',
    title: L('Yangi relizlar', 'Янги релизлар', 'Новые релизы', 'New releases'),
    locales: ['uz-Latn', 'uz-Cyrl', 'ru', 'en'],
    visible: true,
    startsAt: null,
    endsAt: null,
  },
  {
    id: 'hs_3',
    type: 'premieres',
    title: L(
      'Yangi yil premyeralari',
      'Янги йил премьералари',
      'Новогодние премьеры',
      'New Year premieres',
    ),
    locales: ['uz-Latn', 'uz-Cyrl', 'ru'],
    visible: true,
    startsAt: ago(60 * 24),
    endsAt: ahead(60 * 24 * 14),
  },
  {
    id: 'hs_4',
    type: 'charts',
    title: L(
      'Top 100 O‘zbekiston',
      'Топ 100 Ўзбекистон',
      'Топ-100 Узбекистан',
      'Top 100 Uzbekistan',
    ),
    locales: ['uz-Latn', 'uz-Cyrl', 'ru', 'en'],
    visible: true,
    startsAt: null,
    endsAt: null,
  },
  {
    id: 'hs_5',
    type: 'editorial_playlists',
    title: L('Muharrir tanlovi', 'Муҳаррир танлови', 'Выбор редакции', 'Editor’s picks'),
    locales: ['uz-Latn', 'uz-Cyrl', 'ru', 'en'],
    visible: true,
    startsAt: null,
    endsAt: null,
  },
  {
    id: 'hs_6',
    type: 'recommendations',
    title: L('Siz uchun', 'Сиз учун', 'Для вас', 'For you'),
    locales: ['uz-Latn', 'uz-Cyrl', 'ru', 'en'],
    visible: true,
    startsAt: null,
    endsAt: null,
  },
  {
    id: 'hs_7',
    type: 'genres',
    title: L('Janrlar', 'Жанрлар', 'Жанры', 'Genres'),
    locales: ['uz-Latn', 'uz-Cyrl', 'ru', 'en'],
    visible: false,
    startsAt: null,
    endsAt: null,
  },
  {
    id: 'hs_8',
    type: 'artists',
    title: L('Diqqat markazida', 'Диққат марказида', 'В центре внимания', 'Spotlight'),
    locales: ['uz-Latn', 'uz-Cyrl'],
    visible: true,
    startsAt: null,
    endsAt: null,
  },
];
export const banners: HomeBanner[] = [
  {
    id: 'bn_1',
    title: L(
      'Yangi yil kolleksiyasi',
      'Янги йил коллекцияси',
      'Новогодняя коллекция',
      'New Year collection',
    ),
    imageUrl: null,
    targetUrl: 'zornavo://playlist/new-year',
    startsAt: ago(60 * 24 * 3),
    endsAt: ahead(60 * 24 * 12),
    locales: ['uz-Latn', 'uz-Cyrl', 'ru', 'en'],
    active: true,
  },
  {
    id: 'bn_2',
    title: L(
      'Shahzoda — yangi albom',
      'Шаҳзода — янги альбом',
      'Шахзода — новый альбом',
      'Shahzoda — new album',
    ),
    imageUrl: null,
    targetUrl: 'zornavo://album/alb_0005',
    startsAt: ago(60 * 24),
    endsAt: ahead(60 * 24 * 6),
    locales: ['uz-Latn', 'uz-Cyrl', 'ru'],
    active: true,
  },
  {
    id: 'bn_3',
    title: L(
      'Premium 30 kun bepul',
      'Premium 30 кун бепул',
      'Premium 30 дней бесплатно',
      'Premium free for 30 days',
    ),
    imageUrl: null,
    targetUrl: 'zornavo://premium',
    startsAt: ahead(60 * 24 * 10),
    endsAt: null,
    locales: ['uz-Latn', 'uz-Cyrl', 'ru', 'en'],
    active: false,
  },
];
export interface EditorialPlaylist {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
  status: 'draft' | 'scheduled' | 'published';
  publishAt: string | null;
  followers: number;
}
export const playlists: EditorialPlaylist[] = [
  {
    id: 'pl_1',
    name: 'Yangi yil kayfiyati',
    description: 'Bayram oqshomi uchun eng yaxshi qo‘shiqlar',
    trackIds: catalogTracks.slice(0, 9).map((t) => t.id),
    status: 'published',
    publishAt: ago(60 * 24 * 5),
    followers: 18400,
  },
  {
    id: 'pl_2',
    name: 'O‘zbek pop: top 50',
    description: 'Haftaning eng ko‘p tinglangan qo‘shiqlari',
    trackIds: catalogTracks.slice(10, 22).map((t) => t.id),
    status: 'published',
    publishAt: ago(60 * 24 * 40),
    followers: 92100,
  },
  {
    id: 'pl_3',
    name: 'Maqom durdonalari',
    description: 'Shashmaqomdan tanlangan ijrolar',
    trackIds: catalogTracks.slice(30, 36).map((t) => t.id),
    status: 'scheduled',
    publishAt: ahead(60 * 24 * 2),
    followers: 0,
  },
  {
    id: 'pl_4',
    name: 'Yo‘l uchun',
    description: '',
    trackIds: [],
    status: 'draft',
    publishAt: null,
    followers: 0,
  },
];
export interface PremiereRow {
  id: string;
  title: string;
  artist: string;
  kind: 'premiere' | 'featured';
  startsAt: string;
  endsAt: string;
  slot: number;
  status: 'scheduled' | 'active' | 'ended';
  targetType: 'track' | 'album' | 'video';
  targetId: string;
  /** Bo'sh — barcha tillarda koʻrinadi. */ locale: string | null;
}
export const premieres: PremiereRow[] = Array.from({ length: 7 }, (_, i) => ({
  id: id('pr', i + 1),
  title: TRACKS[i + 4]!,
  artist: ARTISTS[i + 2]!,
  kind: i % 3 ? 'featured' : 'premiere',
  startsAt: i < 2 ? ago(60 * 24 * (3 - i)) : ahead(60 * 24 * i),
  endsAt: ahead(60 * 24 * (i + 7)),
  slot: (i % 4) + 1,
  status: i < 2 ? 'active' : i === 6 ? 'ended' : 'scheduled',
  targetType: 'track',
  targetId: id('trk', i + 5),
  locale: null,
}));
export interface StaticPage {
  id: string;
  slug: string;
  title: Record<string, string>;
  body: Record<string, string>;
  status: 'published' | 'draft';
  updatedAt: string;
}
export const pages: StaticPage[] = [
  {
    id: 'pg_1',
    slug: 'terms',
    title: L(
      'Foydalanish shartlari',
      'Фойдаланиш шартлари',
      'Условия использования',
      'Terms of use',
    ),
    body: L(
      '1. Umumiy qoidalar\n\nZoʻrNavo xizmatidan foydalanish orqali siz ushbu shartlarga rozilik bildirasiz…',
      '1. Умумий қоидалар\n\nZoʻrNavo хизматидан фойдаланиш орқали…',
      '1. Общие положения\n\nИспользуя сервис ZoʻrNavo, вы соглашаетесь…',
      '1. General\n\nBy using ZoʻrNavo you agree to these terms…',
    ),
    status: 'published',
    updatedAt: ago(60 * 24 * 12),
  },
  {
    id: 'pg_2',
    slug: 'privacy',
    title: L(
      'Maxfiylik siyosati',
      'Махфийлик сиёсати',
      'Политика конфиденциальности',
      'Privacy policy',
    ),
    body: L(
      "Biz qanday ma'lumotlarni yig'amiz va ulardan qanday foydalanamiz…",
      'Биз қандай маълумотларни йиғамиз…',
      'Какие данные мы собираем и как используем…',
      '',
    ),
    status: 'published',
    updatedAt: ago(60 * 24 * 30),
  },
  {
    id: 'pg_3',
    slug: 'artist-faq',
    title: L(
      "San'atkorlar uchun savollar",
      'Санъаткорлар учун саволлар',
      'Вопросы для артистов',
      '',
    ),
    body: L(
      'Relizni qanday yuklayman?\n\nStudio kabinetida “Yangi reliz” tugmasini bosing…',
      '',
      'Как загрузить релиз?…',
      '',
    ),
    status: 'draft',
    updatedAt: ago(300),
  },
];
export interface TranslationRow {
  key: string;
  'uz-Latn': string;
  'uz-Cyrl': string;
  ru: string;
  en: string;
}
export const translations: TranslationRow[] = [
  ['player.play', 'Ijro etish', 'Ижро этиш', 'Воспроизвести', 'Play'],
  ['player.pause', 'Pauza', 'Пауза', 'Пауза', 'Pause'],
  ['player.next', 'Keyingisi', 'Кейингиси', 'Следующий', 'Next'],
  [
    'player.skipLimit',
    'Soatlik o‘tkazib yuborish limiti tugadi',
    '',
    'Лимит пропусков на час исчерпан',
    '',
  ],
  ['home.greeting.morning', 'Xayrli tong', 'Хайрли тонг', 'Доброе утро', 'Good morning'],
  ['home.greeting.evening', 'Xayrli kech', '', 'Добрый вечер', 'Good evening'],
  ['library.liked', 'Yoqtirgan qo‘shiqlar', 'Ёқтирган қўшиқлар', 'Любимые треки', 'Liked songs'],
  ['premium.cta', "Premium'ga o‘tish", '', 'Перейти на Premium', ''],
  [
    'premium.family',
    'Oila tarifi — 6 kishigacha',
    'Оила тарифи — 6 кишигача',
    'Семейный — до 6 человек',
    'Family — up to 6 people',
  ],
  [
    'search.empty',
    'Hech narsa topilmadi',
    'Ҳеч нарса топилмади',
    'Ничего не найдено',
    'Nothing found',
  ],
  [
    'ads.skipIn',
    '{sec} soniyadan keyin o‘tkazish',
    '',
    'Пропустить через {sec} с',
    'Skip in {sec}s',
  ],
  ['lyrics.title', 'Qo‘shiq matni', 'Қўшиқ матни', 'Текст песни', 'Lyrics'],
].map(([key, a, b, c, d]) => ({ key: key!, 'uz-Latn': a!, 'uz-Cyrl': b!, ru: c!, en: d! }));

// ---------- San'atkorlar, shartnomalar ----------
export interface ApplicationRow {
  id: string;
  kind: 'artist' | 'label';
  name: string;
  applicant: string;
  phone: string;
  documents: number;
  submittedAt: string;
  status: 'pending' | 'approved' | 'rejected';
}
export const applications: ApplicationRow[] = Array.from({ length: 9 }, (_, i) => ({
  id: id('app', i + 1),
  kind: i % 3 === 2 ? 'label' : 'artist',
  name:
    i % 3 === 2
      ? pick(['Sado Records', 'Tarona Music', 'Navo Studio'])
      : pick(['Asal', 'DJ Temur', 'Guruh “Bahor”', 'Mirjalol', 'Zilola']),
  applicant: person(),
  phone: phone(),
  documents: int(1, 3),
  submittedAt: ago(int(30, 6000)),
  status: i < 6 ? 'pending' : i === 6 ? 'rejected' : 'approved',
}));
export interface ClaimRow {
  id: string;
  artistPage: string;
  claimant: string;
  evidence: string;
  submittedAt: string;
  status: 'pending' | 'approved' | 'rejected';
}
export const claims: ClaimRow[] = [
  {
    id: 'clm_1',
    artistPage: 'Yulduz Usmonova',
    claimant: 'Yulduz Usmonova (rasmiy menejer)',
    evidence: 'Instagram tasdiqlangan akkaunt, menejerlik shartnomasi',
    submittedAt: ago(400),
    status: 'pending',
  },
  {
    id: 'clm_2',
    artistPage: 'Bojalar',
    claimant: 'Bojalar guruhi',
    evidence: 'YouTube rasmiy kanal havolasi',
    submittedAt: ago(2600),
    status: 'pending',
  },
  {
    id: 'clm_3',
    artistPage: 'Konsta',
    claimant: 'Konsta Music LLC',
    evidence: 'Davlat guvohnomasi',
    submittedAt: ago(9000),
    status: 'approved',
  },
];
export interface LabelRow {
  id: string;
  name: string;
  inn: string;
  artists: number;
  owner: string;
  status: 'active' | 'pending' | 'suspended';
  verified?: boolean;
  createdAt: string;
}
export const labels: LabelRow[] = [
  {
    id: 'lbl_1',
    name: 'Oltin Nota Records',
    inn: '305123456',
    artists: 5,
    owner: 'Sherzod Qodirov',
    status: 'active',
    createdAt: ago(60 * 24 * 300),
  },
  {
    id: 'lbl_2',
    name: 'Tarona Music',
    inn: '306987654',
    artists: 3,
    owner: 'Gulnora Azimova',
    status: 'active',
    createdAt: ago(60 * 24 * 120),
  },
  {
    id: 'lbl_3',
    name: 'Sado Records',
    inn: '307456123',
    artists: 0,
    owner: 'Rustam Yusupov',
    status: 'pending',
    createdAt: ago(60 * 20),
  },
];
export interface ContractTemplate {
  id: string;
  name: string;
  version: number;
  body: string;
  /** Barcha tillardagi matn (real API); yo'q bo'lsa `body` = uz-Latn. */ texts?: Partial<
    Record<'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en', string>
  >;
  changes: string;
  publishedAt: string;
  signatures: number;
  pending: number;
}
export const contractTemplates: ContractTemplate[] = [
  {
    id: 'ct_artist',
    name: "San'atkor litsenziya shartnomasi",
    version: 3,
    body: "1. TARAFLAR\n\nZornavo MChJ (keyingi o'rinlarda — Platforma) va San'atkor…\n\n2. SHARTNOMA PREDMETI\n\nSan'atkor Platformaga yozuvlarni tarqatish uchun noeksklyuziv litsenziya beradi…\n\n3. DAROMAD TAQSIMOTI\n\nPlatforma ulushi 30%…",
    changes: 'Royalti hisob-kitobi formulasi aniqlashtirildi; minimal tinglash vaqti 30 soniya',
    publishedAt: ago(60 * 24 * 9),
    signatures: 184,
    pending: 31,
  },
  {
    id: 'ct_label',
    name: 'Leybl shartnomasi',
    version: 2,
    body: '1. TARAFLAR\n\nZornavo MChJ va Leybl…',
    changes: "Leybl ichidagi ruxsatlar bo'limi qo'shildi",
    publishedAt: ago(60 * 24 * 60),
    signatures: 12,
    pending: 1,
  },
];
export interface SignatureRow {
  id: string;
  signer: string;
  template: string;
  version: number;
  signedAt: string;
  ip: string;
  hash: string;
}
export const signatures: SignatureRow[] = Array.from({ length: 24 }, (_, i) => ({
  id: id('sig', i + 1),
  signer: ARTISTS[i % ARTISTS.length]!,
  template: i % 6 === 5 ? 'Leybl shartnomasi' : "San'atkor litsenziya shartnomasi",
  version: i % 4 === 0 ? 2 : 3,
  signedAt: ago(int(60, 90000)),
  ip: `213.230.${int(64, 127)}.${int(1, 254)}`,
  hash: Array.from({ length: 16 }, () => '0123456789abcdef'[int(0, 15)]).join(''),
}));

// ---------- Moliya ----------
const P = (
  code: Plan['code'],
  a: string,
  b: string,
  c: string,
  d: string,
  max: number,
  price: number,
  trial: number,
): Plan => ({
  code,
  name: L(a, b, c, d),
  maxMembers: max,
  trialDays: trial,
  prices: [
    { period: 'month', amountUzs: price },
    { period: 'year', amountUzs: price * 10 },
  ],
  active: true,
});
export const plans: Plan[] = [
  P('individual', 'Individual', 'Индивидуал', 'Индивидуальный', 'Individual', 1, 29000, 30),
  P('duo', 'Duo', 'Дуо', 'Дуо', 'Duo', 2, 39000, 30),
  P('family', 'Oila', 'Оила', 'Семейный', 'Family', 6, 49000, 30),
  P('student', 'Talaba', 'Талаба', 'Студенческий', 'Student', 1, 15000, 30),
];
export const promoCodes: PromoCode[] = [
  {
    code: 'YANGIYIL2027',
    discountPercent: 50,
    plans: ['individual', 'family'],
    maxRedemptions: 5000,
    redemptions: 1840,
    expiresAt: ahead(60 * 24 * 20),
    active: true,
  },
  {
    code: 'TALABA',
    discountPercent: 30,
    plans: ['student'],
    maxRedemptions: null,
    redemptions: 612,
    expiresAt: null,
    active: true,
  },
  {
    code: 'BETA-TEST',
    discountPercent: 100,
    plans: ['individual'],
    maxRedemptions: 300,
    redemptions: 300,
    expiresAt: ago(60 * 24 * 3),
    active: false,
  },
];
export const transactions: Transaction[] = Array.from({ length: 48 }, (_, i) => {
  const plan = pick(['individual', 'individual', 'family', 'student', 'duo'] as const);
  const st =
    i % 11 === 3 ? 'failed' : i % 17 === 8 ? 'refunded' : i % 13 === 6 ? 'pending' : 'succeeded';
  return {
    id: id('txn', i + 1),
    provider: pick(['click', 'payme', 'uzum', 'card'] as const),
    providerTxnId: String(int(10_000_000, 99_999_999)),
    userName: person(),
    plan,
    amountUzs: plans.find((p) => p.code === plan)!.prices[0]!.amountUzs,
    status: st,
    createdAt: ago(i * 47 + int(1, 40)),
    errorCode: st === 'failed' ? pick(['INSUFFICIENT_FUNDS', 'CARD_EXPIRED', 'TIMEOUT']) : null,
  };
});
export const royalties: RoyaltyPeriod[] = [
  '2026-11',
  '2026-10',
  '2026-09',
  '2026-08',
  '2026-07',
  '2026-06',
].map((period, i) => ({
  id: `roy_${period}`,
  period,
  grossUzs: 0,
  platformSharePercent: 30,
  poolUzs: 0,
  countedStreams: 4_812_000 - i * 520_000,
  excludedStreams: 18_400 - i * 1900,
  status: i === 0 ? 'calculated' : 'closed',
  preparedBy: 'Diyora Xasanova',
  approvedBy: i === 0 ? null : 'Akmal Rasulov',
}));
export interface Payee {
  name: string;
  streams: number;
  amountUzs: number;
  share: number;
}
export const topPayees: Payee[] = ARTISTS.slice(0, 8).map((name, i) => ({
  name,
  streams: Math.round(612_000 / (i + 1.3)),
  amountUzs: 0,
  share: 1 / (i + 1.3) / 6,
}));

// ---------- Reklama, bildirishnomalar ----------
export const ads: AdCampaign[] = [
  {
    id: 'ad_1',
    name: 'Yangi yil aksiyasi',
    advertiser: 'Korzinka',
    type: 'video',
    status: 'active',
    startsAt: ago(60 * 24 * 5),
    endsAt: ahead(60 * 24 * 10),
    targeting: {
      languages: ['uz-Latn', 'uz-Cyrl', 'ru'],
      cities: ['Toshkent'],
      ageMin: 18,
      ageMax: 45,
      devices: ['android', 'ios'],
    },
    frequencyEveryNTracks: 4,
    dailyCap: 200000,
    clickUrl: 'https://korzinka.uz',
    stats: { impressions: 1_284_000, clicks: 21_840, completed: 902_000 },
  },
  {
    id: 'ad_2',
    name: 'Uzum Market — chegirmalar',
    advertiser: 'Uzum',
    type: 'player_cover',
    status: 'active',
    startsAt: ago(60 * 24 * 12),
    endsAt: ahead(60 * 24 * 2),
    targeting: {
      languages: ['uz-Latn', 'ru'],
      cities: [],
      ageMin: 16,
      ageMax: 60,
      devices: ['android', 'ios', 'web'],
    },
    frequencyEveryNTracks: 3,
    dailyCap: null,
    clickUrl: 'https://uzum.uz',
    stats: { impressions: 3_410_000, clicks: 40_920, completed: 0 },
  },
  {
    id: 'ad_3',
    name: 'Beeline 5G',
    advertiser: 'Beeline',
    type: 'banner',
    status: 'paused',
    startsAt: ago(60 * 24 * 20),
    endsAt: ahead(60 * 24 * 20),
    targeting: {
      languages: ['uz-Latn', 'uz-Cyrl', 'ru', 'en'],
      cities: ['Toshkent', 'Samarqand'],
      ageMin: 18,
      ageMax: 35,
      devices: ['android'],
    },
    frequencyEveryNTracks: 5,
    dailyCap: 100000,
    clickUrl: 'https://beeline.uz',
    stats: { impressions: 640_000, clicks: 5_120, completed: 0 },
  },
  {
    id: 'ad_4',
    name: 'Payme Navro‘z',
    advertiser: 'Payme',
    type: 'video',
    status: 'scheduled',
    startsAt: ahead(60 * 24 * 80),
    endsAt: ahead(60 * 24 * 95),
    targeting: {
      languages: ['uz-Latn', 'uz-Cyrl'],
      cities: [],
      ageMin: 18,
      ageMax: 65,
      devices: ['android', 'ios'],
    },
    frequencyEveryNTracks: 4,
    dailyCap: null,
    clickUrl: 'https://payme.uz',
    stats: { impressions: 0, clicks: 0, completed: 0 },
  },
];
export interface PushCampaign {
  id: string;
  title: string;
  body: string;
  segment: 'all' | 'free' | 'premium' | 'inactive7' | 'artists';
  status: 'draft' | 'scheduled' | 'sent';
  sendAt: string;
  reach: number;
  opened: number;
}
export const pushCampaigns: PushCampaign[] = [
  {
    id: 'push_1',
    title: 'Shahzodaning yangi albomi chiqdi 🎶',
    body: '“Sog‘inch” albomini birinchilardan bo‘lib tinglang',
    segment: 'all',
    status: 'sent',
    sendAt: ago(60 * 26),
    reach: 182_400,
    opened: 24_900,
  },
  {
    id: 'push_2',
    title: 'Sizni sog‘indik!',
    body: 'Siz uchun yangi pleylist tayyorladik',
    segment: 'inactive7',
    status: 'scheduled',
    sendAt: ahead(60 * 5),
    reach: 41_200,
    opened: 0,
  },
  {
    id: 'push_3',
    title: 'Premium 50% chegirma',
    body: 'YANGIYIL2027 promokodi bilan',
    segment: 'free',
    status: 'draft',
    sendAt: ahead(60 * 24),
    reach: 0,
    opened: 0,
  },
];

// ---------- Tizim ----------
export interface ServiceHealth {
  name: string;
  status: 'healthy' | 'degraded' | 'down';
  latencyMs: number;
  uptime: number;
}
export const services: ServiceHealth[] = [
  { name: 'API', status: 'healthy', latencyMs: 42, uptime: 0.9998 },
  { name: 'PostgreSQL', status: 'healthy', latencyMs: 3, uptime: 0.9999 },
  { name: 'Redis', status: 'healthy', latencyMs: 1, uptime: 1 },
  { name: 'Meilisearch', status: 'healthy', latencyMs: 18, uptime: 0.9996 },
  { name: 'Transcoder', status: 'degraded', latencyMs: 940, uptime: 0.991 },
  { name: 'R2 / CDN', status: 'healthy', latencyMs: 27, uptime: 0.9999 },
];
export interface QueueStat {
  name: string;
  waiting: number;
  active: number;
  failed: number;
  workers: number;
}
export const queues: QueueStat[] = [
  { name: 'transcode', waiting: 38, active: 6, failed: 4, workers: 6 },
  { name: 'notifications', waiting: 0, active: 2, failed: 0, workers: 2 },
  { name: 'search-index', waiting: 12, active: 1, failed: 0, workers: 2 },
  { name: 'royalty', waiting: 0, active: 0, failed: 0, workers: 1 },
  { name: 'sms', waiting: 3, active: 1, failed: 1, workers: 2 },
];
export interface FailedJob {
  id: string;
  queue: string;
  target: string;
  error: string;
  attempts: number;
  failedAt: string;
}
export const failedJobs: FailedJob[] = [
  {
    id: 'job_9012',
    queue: 'transcode',
    target: '“Yangi kun” — Rayhon (WAV, 24-bit)',
    error: 'ffmpeg: Invalid data found when processing input',
    attempts: 3,
    failedAt: ago(14),
  },
  {
    id: 'job_9007',
    queue: 'transcode',
    target: '“Ketma” — Jasur Umirov (FLAC)',
    error: 'Timeout after 600s',
    attempts: 3,
    failedAt: ago(52),
  },
  {
    id: 'job_8991',
    queue: 'transcode',
    target: '“Bir kun” — Konsta (MP3 320)',
    error: 'Loudness analysis failed: silent track',
    attempts: 2,
    failedAt: ago(140),
  },
  {
    id: 'job_8980',
    queue: 'transcode',
    target: '“Orzular” — Lola Yuldasheva (WAV)',
    error: 'S3: SlowDown — please reduce request rate',
    attempts: 3,
    failedAt: ago(220),
  },
  {
    id: 'job_8975',
    queue: 'sms',
    target: '+998 90 *** ** 41',
    error: 'Eskiz: 503 Service Unavailable',
    attempts: 3,
    failedAt: ago(35),
  },
];
export interface SmsStat {
  provider: 'eskiz' | 'playmobile' | 'onlinegroup';
  deliveryRate: number;
  sent24h: number;
  balanceUzs: number;
  status: 'healthy' | 'degraded' | 'down';
}
export const smsStats: SmsStat[] = [
  {
    provider: 'eskiz',
    deliveryRate: 0.962,
    sent24h: 18420,
    balanceUzs: 4_120_000,
    status: 'degraded',
  },
  {
    provider: 'playmobile',
    deliveryRate: 0.988,
    sent24h: 2310,
    balanceUzs: 9_800_000,
    status: 'healthy',
  },
  {
    provider: 'onlinegroup',
    deliveryRate: 0.979,
    sent24h: 410,
    balanceUzs: 1_250_000,
    status: 'healthy',
  },
];
export const storage = [
  { bucket: 'originals', bytes: 2.84e12, costUsd: 42.6 },
  { bucket: 'media (HLS)', bytes: 1.92e12, costUsd: 28.8 },
  { bucket: 'uploads', bytes: 0.11e12, costUsd: 1.7 },
  { bucket: 'backups', bytes: 0.64e12, costUsd: 9.6 },
];
export const flags: FeatureFlag[] = [
  {
    key: 'lyrics.karaoke',
    description: 'Sinxron matn (karaoke) pleyerda',
    enabled: true,
    rolloutPercent: 100,
    targeting: { platforms: [], locales: [], plans: [] },
    updatedAt: ago(60 * 24 * 4),
  },
  {
    key: 'player.crossfade',
    description: 'Treklar orasida silliq o‘tish',
    enabled: true,
    rolloutPercent: 25,
    targeting: {
      platforms: ['android', 'ios'],
      locales: [],
      plans: ['individual', 'family', 'duo', 'student'],
    },
    updatedAt: ago(300),
  },
  {
    key: 'home.ai_mix',
    description: 'Shaxsiy “Kunlik miks” pleylisti',
    enabled: true,
    rolloutPercent: 10,
    targeting: { platforms: ['android'], locales: ['uz-Latn'], plans: [] },
    updatedAt: ago(60 * 30),
  },
  {
    key: 'social.share_story',
    description: 'Instagram stories’ga ulashish',
    enabled: false,
    rolloutPercent: 0,
    targeting: { platforms: ['ios'], locales: [], plans: [] },
    updatedAt: ago(60 * 24 * 10),
  },
  {
    key: 'checkout.uzum',
    description: 'Uzum orqali to‘lov',
    enabled: true,
    rolloutPercent: 50,
    targeting: { platforms: [], locales: [], plans: [] },
    updatedAt: ago(60 * 5),
  },
];
export const initialSettings: PlatformSettings = {
  allFree: true,
  skipLimitPerHour: 6,
  freeShuffleOnly: true,
  welcomeTrialDays: 30,
  adFrequencyEveryNTracks: 4,
  videoAdEveryNViews: 3,
  videoAdSkippableAfterSec: 5,
  minPlaySeconds: 30,
  smsProvidersOrder: ['eskiz', 'playmobile', 'onlinegroup'],
  supportedLocales: ['uz-Latn', 'uz-Cyrl', 'ru', 'en'],
  defaultLocale: 'uz-Latn',
  platformSharePercent: 30,
  paymentFeePercents: { click: 0, payme: 0, uzum: 0, card: 0, app_store: 0, google_play: 0 },
  revenueTaxMode: 'none',
  revenueTaxPercent: 0,
  minPayoutUzs: 100000,
  maintenanceMode: false,
  maintenanceMessage: 'Texnik ishlar olib borilmoqda. Tez orada qaytamiz!',
  guestAccessWeb: true,
  adminStepUp: false,
  otpTelegramFirst: true,
  artistWeeklyReport: true,
  guestAccessMobile: true,
  appPromo: {
    iosUrl: '',
    androidUrl: '',
    strip: true,
    sheet: true,
    sheetAfterPlays: 3,
    snoozeDays: 14,
  },
  minAppVersion: { ios: '1.0.0', android: '1.0.0' },
  forceUpdate: false,
  announcement: {
    enabled: false,
    text: { 'uz-Latn': '', 'uz-Cyrl': '', ru: '', en: '' },
    tone: 'info',
  },
};

// ---------- Qo'llab-quvvatlash, maxfiylik, firibgarlik, huquq ----------
export const tickets: SupportTicket[] = Array.from({ length: 12 }, (_, i) => {
  const u = person();
  const subj = [
    "Premium to'lov qilindi, lekin yoqilmadi",
    'Qo‘shiq ijro etilmayapti',
    'Akkauntni tiklash',
    'Yangi trek qo‘shishni so‘rayman',
    'Ilova tez-tez yopilib qolyapti',
    'Reklama juda ko‘p',
    'Telefon raqamni o‘zgartirish',
    'Oila tarifiga a’zo qo‘sha olmayapman',
  ][i % 8]!;
  // Admin ko'rinishidagi qo'shimchalar (raqam, ichki izoh, ilova) — API `ticketView` bilan bir xil.
  const extra =
    i === 0
      ? [
          {
            from: 'agent' as const,
            author: 'Bobur Aliyev',
            body: 'Click tranzaksiyasi topildi, moliya bo‘limiga yuborildi.',
            at: ago(10),
            internal: true,
            attachments: ['ast_receipt_1'],
          },
        ]
      : [];
  const base: SupportTicket = {
    id: id('tkt', i + 101),
    subject: subj,
    category: (
      ['payment', 'bug', 'account', 'content', 'bug', 'feedback', 'account', 'payment'] as const
    )[i % 8]!,
    status: i < 7 ? 'open' : i < 9 ? 'pending' : 'resolved',
    priority: i % 4 === 0 ? 'high' : i % 3 ? 'normal' : 'low',
    userName: u,
    assignee: i % 3 === 0 ? 'Bobur Aliyev' : null,
    createdAt: ago(i * 95 + 20),
    messages: [
      {
        from: 'user',
        author: u,
        body: `${subj}. Iltimos, yordam bering. Qurilma: ${pick(['Samsung A54', 'iPhone 13', 'Redmi Note 12'])}, ilova versiyasi 1.0.${int(0, 4)}.`,
        at: ago(i * 95 + 20),
      },
      ...(i % 3 === 0
        ? [
            {
              from: 'agent' as const,
              author: 'Bobur Aliyev',
              body: 'Assalomu alaykum! Murojaatingiz uchun rahmat, tekshiryapmiz.',
              at: ago(i * 95),
            },
          ]
        : []),
    ],
  };
  return Object.assign(base, { number: 1024 - i, messages: [...base.messages, ...extra] });
});
export const privacyRequests: PrivacyRequest[] = Array.from({ length: 7 }, (_, i) => ({
  id: id('prv', i + 1),
  type: i % 3 === 1 ? 'delete' : 'export',
  userName: person(),
  requestedAt: ago(60 * 24 * (i * 3 + 1)),
  dueAt: ahead(60 * 24 * (29 - i * 3)),
  status: i < 4 ? 'new' : i < 6 ? 'in_progress' : 'completed',
}));
export const fraudFlags: FraudFlag[] = Array.from({ length: 8 }, (_, i) => ({
  id: id('frd', i + 1),
  pattern: (['device_farm', 'looping', 'ip_cluster', 'new_accounts_burst', 'short_plays'] as const)[
    i % 5
  ]!,
  trackTitle: TRACKS[i + 2]!,
  artistName: ARTISTS[(i * 3) % ARTISTS.length]!,
  suspiciousStreams: int(2000, 90000),
  devices: int(3, 400),
  ips: int(1, 60),
  score: [96, 91, 84, 77, 72, 65, 58, 41][i]!,
  detectedAt: ago(i * 300 + 30),
  status: i < 6 ? 'open' : i === 6 ? 'excluded' : 'dismissed',
}));
export const takedowns: TakedownRequest[] = [
  {
    id: 'td_1',
    claimant: 'Sony Music Entertainment',
    contentTitle: '“Uzoqda” (cover)',
    contentOwner: 'Ozodbek Nazarbekov',
    basis: 'Original kompozitsiyadan ruxsatsiz foydalanish',
    receivedAt: ago(200),
    status: 'received',
  },
  {
    id: 'td_2',
    claimant: 'Tarona Music',
    contentTitle: '“Navro‘z” remix',
    contentOwner: 'DJ Temur',
    basis: 'Namuna (sample) litsenziyasiz ishlatilgan',
    receivedAt: ago(60 * 26),
    status: 'content_hidden',
  },
  {
    id: 'td_3',
    claimant: 'Yulduz Usmonova',
    contentTitle: '“Oq kaptar” jonli ijro',
    contentOwner: 'Noma’lum yuklovchi',
    basis: 'Ijrochi roziligisiz yozib olingan',
    receivedAt: ago(60 * 24 * 4),
    status: 'disputed',
  },
  {
    id: 'td_4',
    claimant: 'Warner Chappell',
    contentTitle: '“Sen bilan”',
    contentOwner: 'Kamron Saidov',
    basis: 'Matn muallifligi',
    receivedAt: ago(60 * 24 * 15),
    status: 'rejected',
  },
];

// ---------- Admin xavfsizligi ----------
/** Tizim rollari — API seed bilan bir xil (BUILTIN_ADMIN_ROLES + DEFAULT_ROLE_PERMISSIONS). */
const BUILTIN_ROLE_META: Record<
  BuiltinAdminRole,
  { name: string; description: string; memberCount: number }
> = {
  super_admin: { name: 'Super admin', description: 'To‘liq huquq', memberCount: 2 },
  admin: { name: 'Administrator', description: 'Platformani kundalik boshqarish', memberCount: 2 },
  moderator: {
    name: 'Moderator',
    description: 'Kontent moderatsiyasi, firibgarlik va mualliflik huquqi',
    memberCount: 4,
  },
  catalog_editor: {
    name: 'Katalog muharriri',
    description: 'Katalog, import, bosh sahifa va sahifalar',
    memberCount: 3,
  },
  finance: {
    name: 'Moliya',
    description: 'To‘lovlar, tariflar, royalti va to‘lovlar',
    memberCount: 1,
  },
  support: {
    name: 'Qo‘llab-quvvatlash',
    description: 'Murojaatlar va ma’lumot so‘rovlari',
    memberCount: 3,
  },
  marketing: {
    name: 'Marketing',
    description: 'Reklama, bildirishnomalar va muharrirlik',
    memberCount: 1,
  },
};
export const roles: AdminRole[] = [
  ...BUILTIN_ADMIN_ROLES.map((id) => ({
    id,
    ...BUILTIN_ROLE_META[id],
    builtin: true,
    permissions: [...DEFAULT_ROLE_PERMISSIONS[id]],
  })),
  {
    id: 'custom_auditor',
    name: 'Auditor',
    description: 'Moliya va audit jurnalini faqat ko‘rish',
    builtin: false,
    permissions: ['dashboard.view', 'billing.read', 'royalty.read', 'audit.read'],
    memberCount: 1,
  },
];
export interface AdminAccountRow {
  id: string;
  displayName: string;
  email: string;
  roleIds: string[];
  totp: boolean;
  lastLoginAt: string;
  status: 'active' | 'inactive';
}
export const adminAccounts: AdminAccountRow[] = ADMIN_ACCOUNTS.map((a, i) => ({
  ...a,
  totp: i !== 3,
  lastLoginAt: ago(i * 400 + 3),
  status: i === 4 ? 'inactive' : 'active',
}));
export interface LoginEvent {
  id: string;
  admin: string;
  ip: string;
  location: string;
  device: string;
  result: 'success' | 'failed';
  reason: string | null;
  at: string;
}
export const logins: LoginEvent[] = Array.from({ length: 30 }, (_, i) => {
  const failed = i % 7 === 3;
  return {
    id: id('lg', i + 1),
    admin: ADMIN_ACCOUNTS[i % 5]!.email,
    ip:
      failed && i % 2
        ? `185.220.${int(100, 200)}.${int(1, 254)}`
        : `213.230.${int(64, 127)}.${int(1, 254)}`,
    location: failed && i % 2 ? 'Germaniya (Tor)' : 'Toshkent, UZ',
    device: pick(['Chrome · macOS', 'Firefox · Windows', 'Safari · macOS', 'Chrome · Linux']),
    result: failed ? 'failed' : 'success',
    reason: failed ? pick(['TOTP noto‘g‘ri', 'Parol noto‘g‘ri', 'IP ro‘yxatda yo‘q']) : null,
    at: ago(i * 130 + 2),
  };
});
export const approvals: ApprovalRequest[] = [
  {
    id: 'apr_1',
    action: 'royalties.approve',
    summary: '2026-11 royalti: 4 812 000 tinglash, fond 0 so‘m (bepul rejim)',
    requestedBy: 'adm_2',
    requestedAt: ago(90),
    status: 'pending',
    decidedBy: null,
  },
  {
    id: 'apr_5',
    action: 'admins.create',
    summary: 'Yangi admin: Sitora Mirzayeva (Qo‘llab-quvvatlash)',
    requestedBy: 'adm_2',
    requestedAt: ago(45),
    status: 'pending',
    decidedBy: null,
  },
  {
    id: 'apr_2',
    action: 'roles.grant',
    summary: 'Sitora Mirzayeva → “Moliya bo‘limi” roli',
    requestedBy: 'adm_1',
    requestedAt: ago(300),
    status: 'pending',
    decidedBy: null,
  },
  {
    id: 'apr_3',
    action: 'settings.update',
    summary: 'Soatlik o‘tkazish limiti: 6 → 8',
    requestedBy: 'adm_5',
    requestedAt: ago(60 * 24),
    status: 'approved',
    decidedBy: 'adm_1',
  },
  {
    id: 'apr_4',
    action: 'ip_allowlist.update',
    summary: '+ 84.54.70.0/24 (Samarqand ofisi)',
    requestedBy: 'adm_2',
    requestedAt: ago(60 * 24 * 3),
    status: 'rejected',
    decidedBy: 'adm_5',
  },
];
export const ipAllowlist = [
  { cidr: '213.230.64.0/24', label: 'Toshkent ofisi' },
  { cidr: '195.158.10.12/32', label: 'VPN shlyuzi' },
  { cidr: '84.54.112.0/28', label: 'Zaxira kanal' },
];
export const auditLog: AuditLogEntry[] = Array.from({ length: 60 }, (_, i) => {
  const a = pick([
    ['moderation.approve', `track ${id('trk', i + 1)}`],
    ['moderation.reject', `track ${id('trk', i + 7)}`],
    ['user.ban', `user ${id('usr', i + 2)}`],
    ['settings.update', 'skipLimitPerHour'],
    ['flag.update', 'player.crossfade'],
    ['catalog.edit', `album ${id('alb', i + 1)}`],
    ['admin.login', 'session'],
    ['user.impersonate', `user ${id('usr', i + 4)}`],
    ['payout.export', 'batch 2026-10'],
    ['role.request', 'finance'],
  ]);
  return {
    id: id('aud', i + 1),
    at: ago(i * 37 + 1),
    actor: pick(ADMIN_ACCOUNTS).email,
    action: a[0]!,
    target: a[1]!,
    ip: `213.230.${int(64, 127)}.${int(1, 254)}`,
    details:
      a[0] === 'settings.update'
        ? '{"before":6,"after":8}'
        : a[0] === 'moderation.reject'
          ? '{"reason":"cover_low_resolution"}'
          : '{}',
  };
});

// ---------- Analitika ----------
export function seriesDays(n: number, base: number, amp: number, seed = 7) {
  const rr = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(NOW - (n - 1 - i) * 86_400_000);
    const weekly = Math.sin((i / 7) * Math.PI * 2) * 0.08;
    return {
      date: d.toISOString().slice(0, 10),
      value: Math.round(base * (1 + i / (n * 2.2) + weekly + (rr() - 0.5) * amp)),
    };
  });
}
export const analytics = {
  realtime: 3184,
  dau: seriesDays(60, 38_000, 0.08, 1).map((p, i) => ({
    date: p.date,
    dau: p.value,
    wau: Math.round(p.value * 2.6 + i * 80),
    mau: Math.round(p.value * 5.1 + i * 210),
  })),
  cohorts: Array.from({ length: 8 }, (_, c) => ({
    cohort: new Date(NOW - (8 - c) * 7 * 86_400_000).toISOString().slice(0, 10),
    size: int(2400, 6800),
    weeks: Array.from({ length: 8 - c }, (_, w) =>
      w === 0 ? 1 : Math.max(0.12, 0.62 * Math.pow(0.84, w - 1) + (r() - 0.5) * 0.04),
    ),
  })),
  funnel: [
    { step: 'visit', value: 100_000 },
    { step: 'signup', value: 46_200 },
    { step: 'verify', value: 41_800 },
    { step: 'firstPlay', value: 37_900 },
    { step: 'day7', value: 21_300 },
  ],
  topSearches: [
    ['shahzoda', 18420],
    ['yangi yil', 12210],
    ['ozodbek', 9840],
    ['bahor kuyi', 7120],
    ['rayhon', 6980],
    ['maqom', 4410],
    ['remix', 3920],
    ['konsta', 3310],
  ].map(([q, n]) => ({ query: q as string, count: n as number })),
  zeroSearches: [
    ['dua lipa', 2140],
    ['bts', 1880],
    ['eminem', 1310],
    ['podkast', 920],
    ['kino ost', 610],
    ['tamerlan alena', 540],
  ].map(([q, n]) => ({ query: q as string, count: n as number })),
  regions: REGIONS.map((name, i) => ({
    name,
    users: Math.round(120_000 / (i + 1.1) + int(500, 3000)),
  })),
  platforms: [
    { label: 'Android', value: 68 },
    { label: 'iOS', value: 24 },
    { label: 'Web', value: 8 },
  ],
};
