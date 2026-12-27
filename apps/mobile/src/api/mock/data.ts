import type { AlbumSummary, ArtistSummary, TrackSummary } from '@zornavo/shared';
import type { Collection, Genre, Lyrics } from '../types';
import { demoAudioUrl } from './audio';
import { assignCovers, mockCoverUrl } from './covers';

/** Barqaror UUID'lar: a1… artist, a2… albom, a3… trek, a4… toʻplam, a5… pleylist. */
export const mockId = (prefix: string, n: number) =>
  `${prefix}000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

interface RawArtist {
  n: number;
  name: string;
  slug: string;
  colors: [string, string];
  followers: number;
  monthly: number;
  bio: string;
}

const RAW_ARTISTS: RawArtist[] = [
  {
    n: 1,
    name: 'Shohruhxon',
    slug: 'shohruhxon',
    colors: ['#3b82f6', '#1e40af'],
    followers: 2_500_000,
    monthly: 890_000,
    bio: 'Oʻzbekistonning eng mashhur pop sanʼatkorlaridan biri.',
  },
  {
    n: 2,
    name: 'Yulduz Usmonova',
    slug: 'yulduz-usmonova',
    colors: ['#ec4899', '#be185d'],
    followers: 3_200_000,
    monthly: 1_200_000,
    bio: 'Oʻzbek estradasining yulduzi, oʻnlab albomlar muallifi.',
  },
  {
    n: 3,
    name: 'Konsta',
    slug: 'konsta',
    colors: ['#475569', '#1e293b'],
    followers: 890_000,
    monthly: 450_000,
    bio: 'Oʻzbek hip-hop sahnasining yetakchisi.',
  },
  {
    n: 4,
    name: 'Rayhon',
    slug: 'rayhon',
    colors: ['#8b5cf6', '#6d28d9'],
    followers: 1_800_000,
    monthly: 670_000,
    bio: 'Pop va R&B uslubida ijod qiladi.',
  },
  {
    n: 5,
    name: 'Tohir Sodiqov',
    slug: 'tohir-sodiqov',
    colors: ['#f59e0b', '#d97706'],
    followers: 4_500_000,
    monthly: 1_500_000,
    bio: 'Afsonaviy «Bolalar» guruhi asoschisi.',
  },
  {
    n: 6,
    name: 'Munisa Rizayeva',
    slug: 'munisa-rizayeva',
    colors: ['#10b981', '#059669'],
    followers: 1_200_000,
    monthly: 520_000,
    bio: 'Yangi avlod pop yulduzi.',
  },
  {
    n: 7,
    name: 'Shohjahon Joʻrayev',
    slug: 'shohjahon-jorayev',
    colors: ['#06b6d4', '#0891b2'],
    followers: 2_800_000,
    monthly: 980_000,
    bio: 'Oʻzbek maqom sanʼatining ustasi.',
  },
  {
    n: 8,
    name: 'Ozoda Nursaidova',
    slug: 'ozoda-nursaidova',
    colors: ['#f43f5e', '#e11d48'],
    followers: 950_000,
    monthly: 380_000,
    bio: 'Zamonaviy pop sanʼatkori.',
  },
  {
    n: 9,
    name: 'Sherali Joʻrayev',
    slug: 'sherali-jorayev',
    colors: ['#ca8a04', '#a16207'],
    followers: 3_800_000,
    monthly: 1_100_000,
    bio: 'Xalq artisti, maqom ustasi.',
  },
];

export const ARTIST_META = new Map(RAW_ARTISTS.map((a) => [mockId('a1', a.n), a]));

// Rasmli muqovalar: albomlar, to'plamlar va artistlar uchun ID xeshi bo'yicha (takrorlanmaydi; tartib qat'iy).
const COVER_OF = assignCovers([
  ...Array.from({ length: 11 }, (_, i) => mockId('a2', i + 1)),
  ...Array.from({ length: 6 }, (_, i) => mockId('a4', i + 1)),
  ...Array.from({ length: 9 }, (_, i) => mockId('a1', i + 1)),
]);
export const mockCoverFor = (id: string) => mockCoverUrl(COVER_OF.get(id) ?? 0);

export const ARTISTS: ArtistSummary[] = RAW_ARTISTS.map((a) => ({
  id: mockId('a1', a.n),
  name: a.name,
  slug: a.slug,
  avatarUrl: mockCoverFor(mockId('a1', a.n)),
  verified: true,
}));

const artist = (n: number) => ARTISTS[n - 1]!;

interface RawAlbum {
  n: number;
  title: string;
  artist: number;
  year: number;
  type: AlbumSummary['type'];
  colors: [string, string];
}

const RAW_ALBUMS: RawAlbum[] = [
  {
    n: 1,
    title: 'Odamlar nima deydi?',
    artist: 3,
    year: 2026,
    type: 'album',
    colors: ['#57534e', '#1c1917'],
  },
  { n: 2, title: 'Yomgʻir', artist: 1, year: 2025, type: 'album', colors: ['#1d4ed8', '#0f172a'] },
  { n: 3, title: 'Bolalar', artist: 5, year: 2024, type: 'album', colors: ['#6366f1', '#4c1d95'] },
  {
    n: 4,
    title: 'Boringga shukr',
    artist: 6,
    year: 2026,
    type: 'single',
    colors: ['#db2777', '#881337'],
  },
  {
    n: 5,
    title: 'Xitlar',
    artist: 2,
    year: 2023,
    type: 'compilation',
    colors: ['#dc2626', '#450a0a'],
  },
  { n: 6, title: 'Klassika', artist: 7, year: 2023, type: 'album', colors: ['#059669', '#064e3b'] },
  { n: 7, title: 'Unutmoq', artist: 4, year: 2026, type: 'single', colors: ['#0891b2', '#164e63'] },
  { n: 8, title: 'Muhabbat', artist: 8, year: 2025, type: 'ep', colors: ['#7c3aed', '#312e81'] },
  { n: 9, title: 'Klassik', artist: 9, year: 2022, type: 'album', colors: ['#ca8a04', '#713f12'] },
  { n: 10, title: 'Sevgi', artist: 4, year: 2025, type: 'album', colors: ['#ec4899', '#be185d'] },
  { n: 11, title: 'Bahor', artist: 6, year: 2026, type: 'ep', colors: ['#10b981', '#059669'] },
];

export const ALBUMS: AlbumSummary[] = RAW_ALBUMS.map((a) => ({
  id: mockId('a2', a.n),
  title: a.title,
  type: a.type,
  coverUrl: mockCoverFor(mockId('a2', a.n)),
  releaseDate: `${a.year}-0${(a.n % 9) + 1}-15`,
  artists: [artist(a.artist)],
}));

const album = (n: number) => ALBUMS[n - 1]!;

interface RawTrack {
  n: number;
  title: string;
  artist: number;
  feat?: number;
  album: number;
  sec: number;
  plays: number;
  explicit?: boolean;
  genre: string;
}

const RAW_TRACKS: RawTrack[] = [
  { n: 1, title: 'Ona', artist: 3, album: 1, sec: 222, plays: 2_450_000, genre: 'Hip-Hop' },
  { n: 2, title: 'Yomgʻir', artist: 1, album: 2, sec: 195, plays: 5_800_000, genre: 'Pop' },
  { n: 3, title: 'Malikam', artist: 5, album: 3, sec: 245, plays: 8_900_000, genre: 'Retro' },
  { n: 4, title: 'Boringga shukr', artist: 6, album: 4, sec: 210, plays: 3_200_000, genre: 'Pop' },
  {
    n: 5,
    title: 'Qora atirgullar',
    artist: 2,
    album: 5,
    sec: 252,
    plays: 12_500_000,
    genre: 'Estrada',
  },
  { n: 6, title: 'Majnun', artist: 7, album: 6, sec: 310, plays: 7_800_000, genre: 'Maqom' },
  { n: 7, title: 'Kelibdi', artist: 5, album: 3, sec: 235, plays: 6_700_000, genre: 'Retro' },
  { n: 8, title: 'Unutmoq', artist: 4, album: 7, sec: 202, plays: 4_500_000, genre: 'Pop' },
  { n: 9, title: 'Maftun', artist: 8, album: 8, sec: 258, plays: 3_900_000, genre: 'Pop' },
  { n: 10, title: 'Sanam', artist: 9, album: 9, sec: 345, plays: 9_200_000, genre: 'Maqom' },
  { n: 11, title: 'Qizaloq', artist: 1, album: 2, sec: 228, plays: 4_100_000, genre: 'Pop' },
  {
    n: 12,
    title: 'Ey doʻstim',
    artist: 3,
    feat: 1,
    album: 1,
    sec: 242,
    plays: 1_890_000,
    explicit: true,
    genre: 'Hip-Hop',
  },
  { n: 13, title: 'Sevgi', artist: 4, album: 10, sec: 215, plays: 5_600_000, genre: 'Pop' },
  { n: 14, title: 'Ayriliq', artist: 2, album: 5, sec: 268, plays: 8_900_000, genre: 'Estrada' },
  { n: 15, title: 'Bahor', artist: 6, album: 11, sec: 198, plays: 2_800_000, genre: 'Pop' },
  {
    n: 16,
    title: 'Koʻcha qonunlari',
    artist: 3,
    album: 1,
    sec: 201,
    plays: 1_210_000,
    explicit: true,
    genre: 'Hip-Hop',
  },
  {
    n: 17,
    title: 'Sogʻinch qoʻshigʻi (Ona yurtim uchun) — jonli ijro',
    artist: 9,
    album: 9,
    sec: 402,
    plays: 3_050_000,
    genre: 'Maqom',
  },
];

export const TRACKS: TrackSummary[] = RAW_TRACKS.map((t) => {
  const al = album(t.album);
  return {
    id: mockId('a3', t.n),
    title: t.title,
    durationSec: t.sec,
    explicit: Boolean(t.explicit),
    coverUrl: al.coverUrl,
    artists: t.feat ? [artist(t.artist), artist(t.feat)] : [artist(t.artist)],
    album: { id: al.id, title: al.title },
    playCount: t.plays,
    liked: false,
  };
});

export const TRACK_GENRE = new Map(RAW_TRACKS.map((t) => [mockId('a3', t.n), t.genre]));

export const streamUrlFor = (trackId: string) => {
  const idx = TRACKS.findIndex((t) => t.id === trackId);
  return demoAudioUrl(idx < 0 ? 0 : idx);
};

export const COLLECTIONS: (Collection & { trackIds: string[] })[] = [
  {
    n: 1,
    title: 'Ertalabki kayfiyat',
    description: 'Kunni yaxshi boshlash uchun',
    c: ['#fbbf24', '#f59e0b'] as const,
    t: [2, 4, 8, 13, 15],
  },
  {
    n: 2,
    title: 'Tungi sayr',
    description: 'Tungi yoʻl uchun sokin ohanglar',
    c: ['#1e3a8a', '#1e40af'] as const,
    t: [1, 6, 10, 14, 17],
  },
  {
    n: 3,
    title: 'Sport zal',
    description: 'Mashgʻulot vaqtida kuch beradi',
    c: ['#dc2626', '#b91c1c'] as const,
    t: [1, 3, 5, 12, 16],
  },
  {
    n: 4,
    title: 'Romantik kecha',
    description: 'Ikki kishi uchun',
    c: ['#ec4899', '#db2777'] as const,
    t: [4, 8, 9, 13, 15],
  },
  {
    n: 5,
    title: 'Yoz xitlari',
    description: 'Eng issiq yozgi treklar',
    c: ['#06b6d4', '#0891b2'] as const,
    t: [2, 3, 5, 11],
  },
  {
    n: 6,
    title: 'Maqom durdonalari',
    description: 'Mumtoz ohanglar',
    c: ['#10b981', '#059669'] as const,
    t: [6, 10, 17],
  },
].map((c) => ({
  id: mockId('a4', c.n),
  title: c.title,
  description: c.description,
  coverUrl: mockCoverFor(mockId('a4', c.n)),
  trackCount: c.t.length,
  owner: { id: mockId('a9', 0), displayName: 'ZoʻrNavo' },
  isPublic: true,
  editorial: true,
  trackIds: c.t.map((n) => mockId('a3', n)),
}));

export const GENRES: Genre[] = [
  { id: 'milliy-pop', slug: 'milliy-pop', name: 'Milliy pop', colors: ['#eab308', '#c2410c'] },
  { id: 'maqom', slug: 'maqom', name: 'Maqom', colors: ['#10b981', '#0d9488'] },
  { id: 'hip-hop', slug: 'hip-hop', name: 'Hip-hop', colors: ['#475569', '#1e293b'] },
  { id: 'raqsbop', slug: 'raqsbop', name: 'Raqsbop', colors: ['#ec4899', '#f43f5e'] },
  { id: 'retro', slug: 'retro', name: 'Retro xitlar', colors: ['#3b82f6', '#4f46e5'] },
  { id: 'toy', slug: 'toy', name: 'Toʻybop', colors: ['#ef4444', '#ea580c'] },
  { id: 'sokin', slug: 'sokin', name: 'Sokin taronalar', colors: ['#14b8a6', '#06b6d4'] },
  { id: 'estrada', slug: 'estrada', name: 'Estrada', colors: ['#f59e0b', '#d97706'] },
];

const lines = (rows: [number, string][]) =>
  rows.map(([s, text]) => ({ timeMs: Math.round(s * 1000), text }));

export const LYRICS: Record<string, Lyrics> = {
  [mockId('a3', 1)]: {
    synced: true,
    plain: null,
    lines: lines([
      [0, '♪'],
      [4, 'Onam, mening aziz onam'],
      [9, 'Sensiz bu dunyo boʻm-boʻsh, yolgʻiz qolam'],
      [15, 'Yoʻllarim uzoq, lekin yuragim senda'],
      [21, 'Har tong duolaring bilan uygʻonaman'],
      [27, 'Onam, koʻzlaringda nur bor'],
      [33, 'Qoʻllaringda mehr, soʻzlaringda zoʻr'],
      [39, 'Qaytaman, onajon, kut meni'],
      [45, 'Bagʻringga bosib, yupat meni'],
      [52, '♪'],
    ]),
  },
  [mockId('a3', 2)]: {
    synced: true,
    plain: null,
    lines: lines([
      [0, '♪'],
      [3, 'Derazamni chertar yomgʻir'],
      [8, 'Esimga tushar sening koʻzing'],
      [13, 'Har bir tomchi — bir xotira'],
      [18, 'Har bir tomchi — sening soʻzing'],
      [24, 'Yomgʻir, yomgʻir, olib ket'],
      [29, 'Yuragimdagi gʻamni yuvib ket'],
      [35, '♪'],
    ]),
  },
  [mockId('a3', 3)]: {
    synced: false,
    lines: [],
    plain:
      'Malikam, malikam, yuragimning malikasi\nSen bilan oʻtgan kunlar — umrimning eng yaxshisi\n\nKoʻzlaring yulduz misol, soʻzlaring shirin bol\nMalikam, malikam, mening yonimda qol',
  },
};

export const MOCK_OTP_CODE = '123456';
/** Shu raqamga kod soʻralganda mock API "captcha kerak" xatosini qaytaradi (Turnstile oqimini sinash uchun). */
export const MOCK_CAPTCHA_PHONE = '+998900000000';
