/**
 * Mock rejim uchun namuna ma'lumotlar (API tayyor bo'lmaguncha). Barcha ismlar o'ylab topilgan.
 * Mutatsiyalar xotirada saqlanadi va sahifa yangilanganda tiklanadi.
 */
import type {
  ArtistLabelMembership,
  ContractDetail,
  FanComment,
  LabelArtist,
  LabelInvitation,
  LabelTeamMember,
  MaskedBankDetails,
  ReleaseSummary,
  RevenueStatement,
  LabelArtistRevenue,
  StatsOverview,
  StatsRange,
  StudioContextResponse,
  UserMe,
  PlaySource,
} from '@zornavo/shared';

import type { Persona } from './mock-constants';
export { MOCK_OTP, PERSONAS, type Persona } from './mock-constants';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

export const LABEL = { id: 'lbl-oltin-nota', name: 'Oltin Nota Records' };
export const LABEL_SHARQ = { id: 'lbl-sharq', name: 'Sharq Sadolari' };
const LABEL_NAMES: Record<string, string> = {
  [LABEL.id]: LABEL.name,
  [LABEL_SHARQ.id]: LABEL_SHARQ.name,
};
export const labelNameOf = (id: string | null) => (id ? (LABEL_NAMES[id] ?? id) : null);

/** San'atkor bir vaqtda bir nechta leyblda bo'lishi mumkin; ruxsatlar har bir leybl uchun alohida. */
/** Mock: san'atkor chiqib ketgan leyblar (sahifa yangilanguncha). */
export const MOCK_LEFT_LABELS = new Set<string>();

export function mockMemberships(persona: Persona): ArtistLabelMembership[] {
  return baseMemberships(persona).map((m) =>
    MOCK_LEFT_LABELS.has(m.labelId) ? { ...m, status: 'ended' as const } : m,
  );
}

function baseMemberships(persona: Persona): ArtistLabelMembership[] {
  const oltin = (
    p: ArtistLabelMembership['permissions'],
    joinedAt: string,
  ): ArtistLabelMembership => ({
    labelId: LABEL.id,
    labelName: LABEL.name,
    labelVerified: true,
    status: 'active',
    joinedAt,
    permissions: p,
  });
  if (persona === 'artist')
    return [
      oltin({ canUpload: true, canEditProfile: true, canViewRevenue: true }, '2025-02-10'),
      {
        labelId: LABEL_SHARQ.id,
        labelName: LABEL_SHARQ.name,
        labelVerified: false,
        status: 'active',
        joinedAt: '2026-06-01',
        permissions: { canUpload: false, canEditProfile: false, canViewRevenue: false },
      },
    ];
  if (persona === 'artist_signed')
    return [oltin({ canUpload: false, canEditProfile: true, canViewRevenue: false }, '2026-04-02')];
  if (persona === 'both')
    return [oltin({ canUpload: true, canEditProfile: true, canViewRevenue: true }, '2024-10-01')];
  return [];
}

export function mockUser(persona: Persona): UserMe {
  const roles: UserMe['roles'] = ['listener'];
  if (['artist', 'artist_signed', 'both'].includes(persona)) roles.push('artist');
  if (['label_owner', 'label_viewer', 'both'].includes(persona)) roles.push('label_member');
  const names: Record<Persona, string> = {
    artist: 'Nurafshon',
    artist_signed: 'Kamron Saidov',
    label_owner: 'Azamat Rahimov',
    label_viewer: 'Dilnoza Karimova',
    both: 'Azamat Rahimov',
    pending: 'Javlon Tursunov',
    listener: 'Madina Aliyeva',
  };
  return {
    id: '7b0c2a3e-1f4d-4b8a-9c11-0e2f3a4b5c6d',
    displayName: names[persona],
    avatarUrl: null,
    phone: '+998901234567',
    email: null,
    locale: 'uz-Latn',
    roles,
    hideExplicit: false,
    createdAt: '2026-03-14T09:00:00Z',
  };
}

export function mockContext(persona: Persona, totpEnabled: boolean): StudioContextResponse {
  const artist =
    persona === 'artist'
      ? { id: 'art-nurafshon', name: 'Nurafshon', verified: true, labels: mockMemberships(persona) }
      : persona === 'artist_signed'
        ? {
            id: 'art-kamron',
            name: 'Kamron Saidov',
            verified: false,
            labels: mockMemberships(persona),
          }
        : persona === 'both'
          ? { id: 'art-azamat', name: 'Azamat', verified: true, labels: mockMemberships(persona) }
          : null;
  const label =
    persona === 'label_owner' || persona === 'both'
      ? { ...LABEL, role: 'owner' as const, verified: true }
      : persona === 'label_viewer'
        ? { ...LABEL, role: 'viewer' as const, verified: true }
        : null;
  return {
    artist,
    label,
    application:
      persona === 'pending'
        ? {
            kind: 'artist',
            status: 'in_review',
            submittedAt: '2026-12-19T11:20:00Z',
            rejectionReason: null,
          }
        : null,
    totpEnabled,
    artists: artist ? [{ id: artist.id, name: artist.name, role: 'owner' as const }] : [],
    labels: label ? [{ id: label.id, name: label.name, role: label.role }] : [],
  };
}

// ---------- Statistika ----------
const RANGE_DAYS: Record<StatsRange, number> = { '7d': 7, '28d': 28, '90d': 90, '365d': 365 };

export function mockStats(range: StatsRange, scale: number, seed: number): StatsOverview {
  const days = RANGE_DAYS[range];
  const r = rng(seed + days);
  const series: StatsOverview['series'] = [];
  const today = new Date('2026-12-22T00:00:00Z');
  let followers = Math.round(18000 * scale);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000);
    const weekday = d.getUTCDay();
    const trend = 1 + (days - i) / (days * 3);
    const weekend = weekday === 0 || weekday === 6 ? 1.18 : 1;
    const base = 4200 * scale * trend * weekend * (0.85 + r() * 0.3);
    followers += Math.round(base * 0.012 * (0.5 + r()));
    series.push({
      date: d.toISOString().slice(0, 10),
      streams: Math.round(base),
      listeners: Math.round(base * (0.42 + r() * 0.06)),
      followers,
      likes: Math.round(base * (0.05 + r() * 0.02)),
    });
  }
  const sum = (k: 'streams' | 'listeners' | 'likes') => series.reduce((s, p) => s + p[k], 0);
  const streams = sum('streams');
  const prevFactor = 0.82 + r() * 0.12;
  const titles = [
    'Bahor kuyi',
    'Samarqand tunlari',
    'Yuragim',
    "Oq yo'l",
    'Sog‘inch',
    'Shamol',
    'Ona',
    'Yulduzlar',
    'Kel',
    'Ishonch',
  ];
  const topTracks = titles.slice(0, 8).map((title, i) => {
    const s = Math.round((streams / (i + 1.6)) * 0.55);
    return {
      id: `trk-${i}`,
      title,
      artistName:
        scale > 2
          ? ['Nurafshon', 'Kamron Saidov', 'Samo Band', 'Malika Oydin'][i % 4]
          : 'Nurafshon',
      coverUrl: null,
      streams: s,
      listeners: Math.round(s * 0.46),
      saves: Math.round(s * 0.07),
    };
  });
  const sourceWeights: [PlaySource, number][] = [
    ['recommendation', 0.31],
    ['playlist', 0.24],
    ['search', 0.17],
    ['artist', 0.11],
    ['album', 0.07],
    ['chart', 0.05],
    ['library', 0.03],
    ['share', 0.02],
  ];
  const cities: [string, string, number][] = [
    ['UZ', 'Toshkent', 0.38],
    ['UZ', 'Samarqand', 0.11],
    ['UZ', 'Farg‘ona', 0.08],
    ['UZ', 'Andijon', 0.07],
    ['UZ', 'Namangan', 0.065],
    ['UZ', 'Buxoro', 0.05],
    ['UZ', 'Qarshi', 0.04],
    ['UZ', 'Nukus', 0.03],
    ['RU', 'Moskva', 0.06],
    ['KZ', 'Shymkent', 0.025],
    ['TR', 'Istanbul', 0.015],
    ['KR', 'Seul', 0.012],
  ];
  const listeners = sum('listeners');
  return {
    totals: {
      streams: { value: streams, previous: Math.round(streams * prevFactor) },
      listeners: { value: listeners, previous: Math.round(listeners * (prevFactor + 0.05)) },
      followers: { value: series[series.length - 1].followers, previous: series[0].followers },
      likes: { value: sum('likes'), previous: Math.round(sum('likes') * 1.04) },
    },
    series,
    topTracks,
    sources: sourceWeights.map(([source, w]) => ({ source, streams: Math.round(streams * w) })),
    geography: cities.map(([country, city, w]) => ({
      country,
      city,
      listeners: Math.round(listeners * w),
      streams: Math.round(streams * w * 1.1),
    })),
    devices: [
      { device: 'android', share: 0.64 },
      { device: 'ios', share: 0.23 },
      { device: 'web', share: 0.13 },
    ],
  };
}

// ---------- Relizlar ----------
type R = Omit<ReleaseSummary, 'labelName'>;
const N = ['art-nurafshon', 'Nurafshon'] as const;
const K = ['art-kamron', 'Kamron Saidov'] as const;
const S = ['art-samo', 'Samo Band'] as const;
const M = ['art-malika', 'Malika Oydin'] as const;
const rel = (
  id: string,
  title: string,
  type: R['type'],
  status: R['status'],
  trackCount: number,
  releaseDate: string | null,
  updatedAt: string,
  streams: number,
  [artistId, artistName]: readonly [string, string],
  labelId: string | null,
  rejectionReason: string | null = null,
): R => ({
  id,
  title,
  type,
  status,
  coverUrl: null,
  trackCount,
  releaseDate,
  updatedAt,
  rejectionReason,
  streams,
  artistId,
  artistName,
  labelId,
});

/** Mock reliz id'lari UUID ko'rinishida (haqiqiy API bilan bir xil: wizard server qoralamasini UUID bo'yicha taniydi). */
export const mid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Platformadagi relizlar: har birining egasi — mustaqil san'atkor (labelId=null) yoki leybl. */
export const CATALOG: R[] = [
  rel(
    mid(1),
    'Samarqand tunlari',
    'album',
    'published',
    11,
    '2026-09-12',
    '2026-09-12T08:00:00Z',
    1284500,
    N,
    LABEL.id,
  ),
  rel(
    mid(2),
    'Bahor kuyi',
    'single',
    'published',
    1,
    '2026-05-03',
    '2026-05-03T08:00:00Z',
    932110,
    N,
    null,
  ),
  rel(
    mid(3),
    'Yangi yil kechasi',
    'single',
    'scheduled',
    1,
    '2026-12-31',
    '2026-12-18T14:10:00Z',
    0,
    N,
    LABEL_SHARQ.id,
  ),
  rel(mid(4), 'Shamol', 'ep', 'in_review', 4, '2027-01-15', '2026-12-21T10:42:00Z', 0, N, LABEL.id),
  rel(
    mid(5),
    'Ona (akustik)',
    'single',
    'rejected',
    1,
    null,
    '2026-12-10T16:05:00Z',
    0,
    N,
    null,
    "Muqova o'lchami 3000x3000 dan kichik (1600x1600). Iltimos, yuqori sifatli muqova yuklang.",
  ),
  rel(
    mid(6),
    'Ishonch',
    'single',
    'processing',
    1,
    '2027-01-20',
    '2026-12-22T09:15:00Z',
    0,
    N,
    null,
  ),
  rel(mid(7), 'Nomsiz qoralama', 'ep', 'draft', 2, null, '2026-12-20T19:30:00Z', 0, N, null),
  rel(
    mid(8),
    'Eski qo‘shiqlar',
    'compilation',
    'taken_down',
    9,
    '2025-11-01',
    '2026-08-01T12:00:00Z',
    210450,
    N,
    LABEL_SHARQ.id,
  ),
  rel(
    mid(9),
    'Tumaris',
    'single',
    'published',
    1,
    '2026-10-20',
    '2026-10-20T08:00:00Z',
    455300,
    M,
    LABEL.id,
  ),
  rel(
    mid(10),
    'Yo‘llar',
    'album',
    'in_review',
    8,
    '2027-02-01',
    '2026-12-22T07:50:00Z',
    0,
    S,
    LABEL.id,
  ),
  rel(
    mid(11),
    'Kuz',
    'single',
    'published',
    1,
    '2026-11-02',
    '2026-11-02T08:00:00Z',
    188200,
    K,
    LABEL.id,
  ),
  rel(
    mid(12),
    'Ko‘cha',
    'ep',
    'published',
    5,
    '2026-07-14',
    '2026-07-14T08:00:00Z',
    301900,
    S,
    LABEL.id,
  ),
  rel(
    mid(13),
    'Mustaqil yo‘l',
    'single',
    'published',
    1,
    '2026-08-08',
    '2026-08-08T08:00:00Z',
    77400,
    K,
    null,
  ),
  rel(
    mid(14),
    'Sharq qo‘shig‘i',
    'single',
    'published',
    1,
    '2026-03-21',
    '2026-03-21T08:00:00Z',
    120300,
    M,
    LABEL_SHARQ.id,
  ),
];

export function mockCatalog(): ReleaseSummary[] {
  return CATALOG.map((r) => ({ ...r, labelName: labelNameOf(r.labelId) }));
}

/** San'atkor kabineti: shu san'atkorning barcha relizlari (mustaqil + barcha leyblari). Leybl kabineti: faqat shu leybl egalik qilganlari. */
export function mockReleases(view: { artistId: string } | { labelId: string }): ReleaseSummary[] {
  return mockCatalog().filter((r) =>
    'artistId' in view ? r.artistId === view.artistId : r.labelId === view.labelId,
  );
}

/** Oqim kayfiyat teglari (mock; haqiqiy API — `GET /studio/moods`). */
export const MOODS = [
  {
    id: 'f0000000-0000-4000-8000-000000000001',
    names: { 'uz-Latn': 'Quvnoq', ru: 'Весёлое', en: 'Happy' },
  },
  {
    id: 'f0000000-0000-4000-8000-000000000002',
    names: { 'uz-Latn': 'Romantik', ru: 'Романтика', en: 'Romantic' },
  },
  {
    id: 'f0000000-0000-4000-8000-000000000003',
    names: { 'uz-Latn': 'Xotirjam', ru: 'Спокойное', en: 'Chill' },
  },
  {
    id: 'f0000000-0000-4000-8000-000000000004',
    names: { 'uz-Latn': 'Energiya', ru: 'Энергия', en: 'Energy' },
  },
  {
    id: 'f0000000-0000-4000-8000-000000000005',
    names: { 'uz-Latn': 'Gʻamgin', ru: 'Грустное', en: 'Sad' },
  },
];

export const GENRES = [
  {
    id: 'estrada',
    names: { 'uz-Latn': 'Oʻzbek estradasi', ru: 'Узбекская эстрада', en: 'Uzbek pop' },
  },
  { id: 'pop', names: { 'uz-Latn': 'Pop', ru: 'Поп', en: 'Pop' } },
  { id: 'hiphop', names: { 'uz-Latn': 'Hip-hop / Rep', ru: 'Хип-хоп / Рэп', en: 'Hip-hop / Rap' } },
  { id: 'folk', names: { 'uz-Latn': 'Xalq musiqasi', ru: 'Народная', en: 'Folk' } },
  { id: 'maqom', names: { 'uz-Latn': 'Maqom', ru: 'Макомы', en: 'Maqom' } },
  { id: 'rock', names: { 'uz-Latn': 'Rok', ru: 'Рок', en: 'Rock' } },
  { id: 'electronic', names: { 'uz-Latn': 'Elektron', ru: 'Электронная', en: 'Electronic' } },
  { id: 'rnb', names: { 'uz-Latn': 'R&B / Soul', ru: 'R&B / Соул', en: 'R&B / Soul' } },
  { id: 'classical', names: { 'uz-Latn': 'Klassik', ru: 'Классика', en: 'Classical' } },
  { id: 'kids', names: { 'uz-Latn': 'Bolalar uchun', ru: 'Детская', en: 'Kids' } },
];

export function mockRoster(): LabelArtist[] {
  return [
    {
      artistId: 'art-nurafshon',
      name: 'Nurafshon',
      avatarUrl: null,
      verified: true,
      status: 'active',
      joinedAt: '2025-02-10',
      monthlyListeners: 184200,
      releases: 12,
      permissions: { canUpload: true, canEditProfile: true, canViewRevenue: true },
    },
    {
      artistId: 'art-kamron',
      name: 'Kamron Saidov',
      avatarUrl: null,
      verified: false,
      status: 'active',
      joinedAt: '2026-04-02',
      monthlyListeners: 61300,
      releases: 4,
      permissions: { canUpload: false, canEditProfile: true, canViewRevenue: false },
    },
    {
      artistId: 'art-samo',
      name: 'Samo Band',
      avatarUrl: null,
      verified: true,
      status: 'active',
      joinedAt: '2024-11-21',
      monthlyListeners: 97450,
      releases: 7,
      permissions: { canUpload: true, canEditProfile: false, canViewRevenue: true },
    },
    {
      artistId: 'art-malika',
      name: 'Malika Oydin',
      avatarUrl: null,
      verified: true,
      status: 'active',
      joinedAt: '2025-08-30',
      monthlyListeners: 142800,
      releases: 9,
      permissions: { canUpload: true, canEditProfile: true, canViewRevenue: false },
    },
    {
      artistId: 'art-sardor',
      name: 'Sardor Mirzo',
      avatarUrl: null,
      verified: false,
      status: 'invited',
      joinedAt: null,
      monthlyListeners: 0,
      releases: 0,
      permissions: { canUpload: false, canEditProfile: false, canViewRevenue: false },
    },
  ];
}

export function mockTeam(): LabelTeamMember[] {
  return [
    {
      userId: 'u1',
      name: 'Azamat Rahimov',
      phone: '+998901234567',
      email: 'azamat@oltinnota.uz',
      role: 'owner',
      status: 'active',
      addedAt: '2024-10-01',
    },
    {
      userId: 'u2',
      name: 'Shahlo Ergasheva',
      phone: '+998935551122',
      email: 'shahlo@oltinnota.uz',
      role: 'manager',
      status: 'active',
      addedAt: '2025-01-15',
    },
    {
      userId: 'u3',
      name: 'Dilnoza Karimova',
      phone: '+998977003344',
      email: null,
      role: 'viewer',
      status: 'active',
      addedAt: '2025-06-20',
    },
    {
      userId: 'u4',
      name: 'Bekzod Usmonov',
      phone: '+998909998877',
      email: null,
      role: 'manager',
      status: 'invited',
      addedAt: '2026-12-20',
    },
  ];
}

/** Daromad hisobotlari doiralar bo'yicha: mustaqil (labelId=null) va har bir leybl. */
/**
 * Leybl daromadi san'atkorlar kesimida (mock): faol roster san'atkorlari, davrlar `mockStatements` bilan bir xil.
 * Leybl/san'atkor ulushi 70/30 (relizlar splitlari kabi), Kamron — 60/40.
 */
export function mockLabelArtistRevenue(
  q: { period?: string; artistId?: string } = {},
): LabelArtistRevenue {
  const months = ['2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06'];
  const periods = months.slice(1); // joriy oy (2026-11) hali hisoblanmagan — faqat tasdiqlanganlar
  const chosen = q.period ? periods.filter((p) => p === q.period) : periods;
  const artists = mockRoster().filter(
    (a) => a.status === 'active' && (!q.artistId || a.artistId === q.artistId),
  );
  const rows = artists
    .map((a, ai) => {
      const share = a.artistId === 'art-kamron' ? 0.6 : 0.7;
      let streams = 0;
      for (const p of chosen)
        streams += Math.round(a.monthlyListeners * (0.9 + ((ai + months.indexOf(p)) % 4) * 0.07));
      const gross = Math.round(streams * 12.5);
      const label = Math.round(gross * share);
      return {
        artistId: a.artistId,
        artistName: a.name,
        countedStreams: streams,
        grossUzs: gross,
        labelShareUzs: label,
        artistShareUzs: gross - label,
      };
    })
    .filter((r) => r.countedStreams > 0)
    .sort((x, y) => y.grossUzs - x.grossUzs);
  const totals = rows.reduce(
    (t, r) => ({
      countedStreams: t.countedStreams + r.countedStreams,
      grossUzs: t.grossUzs + r.grossUzs,
      labelShareUzs: t.labelShareUzs + r.labelShareUzs,
      artistShareUzs: t.artistShareUzs + r.artistShareUzs,
    }),
    { countedStreams: 0, grossUzs: 0, labelShareUzs: 0, artistShareUzs: 0 },
  );
  return { period: q.period ?? null, periods, rows, totals };
}

export function mockStatements(scopes: (string | null)[]): RevenueStatement[] {
  const months = ['2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06'];
  const weight = (id: string | null) => (id === null ? 1 : id === LABEL.id ? 0.8 : 0.35);
  return scopes.flatMap((labelId) =>
    months.map((period, i) => ({
      period,
      countedStreams: Math.round((140000 - i * 14000 + (i % 2) * 6100) * weight(labelId)),
      totalPlatformStreams: 48_200_000 - i * 3_100_000,
      sharePercent: 0,
      grossUzs: 0,
      netUzs: 0,
      platformSharePercent: 30,
      status: i === 0 ? ('open' as const) : ('calculated' as const),
      labelId,
      labelName: labelNameOf(labelId),
    })),
  );
}

const CONTRACT_BODY = `ZOʻRNAVO PLATFORMASIDA KONTENT JOYLASHTIRISH BO'YICHA LITSENZIYA SHARTNOMASI (OFERTA)

1. Umumiy qoidalar
1.1. Ushbu shartnoma ZoʻrNavo platformasi (keyingi o'rinlarda — "Platforma") va kontent egasi (keyingi o'rinlarda — "Litsenziar") o'rtasida tuziladi.
1.2. Litsenziar shartnoma matni bilan tanishib, "Roziman" belgisini qo'yib va telefoniga yuborilgan SMS kodni kiritib, uning shartlarini to'liq qabul qiladi.

2. Shartnoma predmeti
2.1. Litsenziar Platformaga o'ziga tegishli audio va video yozuvlar, muqovalar va qo'shiq matnlarini O'zbekiston Respublikasi va butun dunyo hududida striming orqali ommaga yetkazish uchun nooeksklyuziv litsenziya beradi.
2.2. Litsenziya kontent Platformada joylashgan butun muddat davomida amal qiladi.

3. Tomonlarning huquq va majburiyatlari
3.1. Litsenziar yuklangan kontentga mualliflik va turdosh huquqlar unga tegishli ekanini kafolatlaydi.
3.2. Platforma kontentni moderatsiyadan o'tkazish, rad etish yoki qonun buzilishi aniqlanganda olib tashlash huquqiga ega.

4. Daromad taqsimoti
4.1. Har oyda hisoblangan tinglashlar soniga qarab pro-rata usulida taqsimlanadi.
4.2. Platforma bepul rejimda ishlayotgan davrda daromad hisoblanmaydi, ammo statistika yuritiladi.

5. Yakuniy qoidalar
5.1. Shartnoma elektron shaklda tuzilgan va qog'oz shakldagi shartnoma bilan teng kuchga ega.
5.2. Nizolar muzokaralar orqali, kelishilmagan taqdirda O'zbekiston Respublikasi qonunchiligiga muvofiq hal qilinadi.`;

export function mockContracts(): ContractDetail[] {
  return [
    {
      id: 'ctr-license-v3',
      templateCode: 'license',
      title: 'Litsenziya shartnomasi (oferta)',
      version: 3,
      status: 'pending',
      signedAt: null,
      textHash: null,
      body: CONTRACT_BODY,
    },
    {
      id: 'ctr-license-v2',
      templateCode: 'license',
      title: 'Litsenziya shartnomasi (oferta)',
      version: 2,
      status: 'superseded',
      signedAt: '2026-02-11T10:21:00Z',
      textHash: 'sha256:9f2c…a41e',
      body: CONTRACT_BODY,
    },
    {
      id: 'ctr-privacy-v1',
      templateCode: 'data',
      title: "Shaxsiy ma'lumotlarni qayta ishlashga rozilik",
      version: 1,
      status: 'signed',
      signedAt: '2026-02-11T10:19:00Z',
      textHash: 'sha256:1b7d…0c93',
      body: CONTRACT_BODY,
    },
  ];
}

export function mockInvitations(): LabelInvitation[] {
  return [
    {
      id: 'inv-1',
      labelId: 'lbl-oltin-nota',
      labelName: 'Oltin Nota Records',
      invitedAt: '2026-12-20T15:00:00Z',
      permissions: { canUpload: true, canEditProfile: true, canViewRevenue: false },
      status: 'pending',
    },
    {
      id: 'inv-2',
      labelId: 'lbl-sharq',
      labelName: 'Sharq Sadolari',
      invitedAt: '2026-10-02T09:00:00Z',
      permissions: { canUpload: false, canEditProfile: false, canViewRevenue: false },
      status: 'declined',
    },
  ];
}

export function mockComments(): FanComment[] {
  const rows: [string, string, string, number, boolean][] = [
    [
      'Samarqand tunlari',
      'Sherzod',
      "Bu qo'shiqni har kuni ishga ketayotib eshitaman. Rahmat! 🔥",
      124,
      false,
    ],
    ['Bahor kuyi', 'Gulnora', 'Konsertingiz qachon Toshkentda bo‘ladi?', 41, true],
    [
      'Samarqand tunlari',
      'Ulug‘bek',
      "Albomdagi 4-trek eng zo'ri. Klip ham chiqaring iltimos",
      88,
      false,
    ],
    ['Yuragim', 'Aziza', 'Ovozingiz juda yoqimli ❤️', 19, false],
    ['Bahor kuyi', 'Timur', 'Remiks versiyasini kutamiz!', 7, false],
  ];
  return rows.map(([trackTitle, authorName, body, likes, replied], i) => ({
    id: `cmt-${i}`,
    trackId: `trk-${i}`,
    trackTitle,
    authorName,
    authorAvatarUrl: null,
    body,
    createdAt: new Date(Date.UTC(2026, 11, 22 - i * 2, 10 + i)).toISOString(),
    likes,
    reply: replied
      ? { body: 'Tez orada e’lon qilamiz, kuzatib boring!', createdAt: '2026-12-21T09:00:00Z' }
      : null,
  }));
}

export const INITIAL_BANK: MaskedBankDetails | null = {
  holderName: 'NURAFSHON XXX',
  bankName: 'Kapitalbank',
  accountMasked: '•••• •••• •••• 4821',
  updatedAt: '2026-06-02T12:00:00Z',
  status: 'verified',
};
