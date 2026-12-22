/**
 * Mock rejim uchun namuna ma'lumotlar (API tayyor bo'lmaguncha). Barcha ismlar o'ylab topilgan.
 * Mutatsiyalar xotirada saqlanadi va sahifa yangilanganda tiklanadi.
 */
import type {
  ContractDetail,
  FanComment,
  LabelArtist,
  LabelInvitation,
  LabelTeamMember,
  MaskedBankDetails,
  ReleaseSummary,
  RevenueStatement,
  StatsOverview,
  StatsRange,
  StudioContextResponse,
  UserMe,
  PlaySource,
} from '@zornavo/shared';

export type Persona = 'artist' | 'artist_signed' | 'label_owner' | 'label_viewer' | 'both' | 'pending' | 'listener';
export const PERSONAS: Persona[] = ['artist', 'artist_signed', 'label_owner', 'label_viewer', 'both', 'pending', 'listener'];
export const MOCK_OTP = '111111';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

const LABEL = { id: 'lbl-oltin-nota', name: 'Oltin Nota Records' };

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
      ? { id: 'art-nurafshon', name: 'Nurafshon', verified: true, labelId: null, labelName: null, labelPermissions: null }
      : persona === 'artist_signed'
        ? { id: 'art-kamron', name: 'Kamron Saidov', verified: false, labelId: LABEL.id, labelName: LABEL.name, labelPermissions: { canUpload: false, canEditProfile: true, canViewRevenue: false } }
        : persona === 'both'
          ? { id: 'art-azamat', name: 'Azamat', verified: true, labelId: LABEL.id, labelName: LABEL.name, labelPermissions: { canUpload: true, canEditProfile: true, canViewRevenue: true } }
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
    application: persona === 'pending' ? { kind: 'artist', status: 'pending', submittedAt: '2026-12-19T11:20:00Z', rejectionReason: null } : null,
    totpEnabled,
  };
}

// ---------- Statistika ----------
const RANGE_DAYS: Record<StatsRange, number> = { '7d': 7, '28d': 28, '90d': 90, '365d': 365 };

export function mockStats(range: StatsRange, scale: number, seed: number): StatsOverview {
  const days = RANGE_DAYS[range];
  const r = rng(seed + days);
  const series: StatsOverview["series"] = [];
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
  const titles = ['Bahor kuyi', 'Samarqand tunlari', 'Yuragim', "Oq yo'l", 'Sog‘inch', 'Shamol', 'Ona', 'Yulduzlar', 'Kel', 'Ishonch'];
  const topTracks = titles.slice(0, 8).map((title, i) => {
    const s = Math.round((streams / (i + 1.6)) * 0.55);
    return { id: `trk-${i}`, title, artistName: scale > 2 ? ['Nurafshon', 'Kamron Saidov', 'Samo Band', 'Malika Oydin'][i % 4] : 'Nurafshon', coverUrl: null, streams: s, listeners: Math.round(s * 0.46), saves: Math.round(s * 0.07) };
  });
  const sourceWeights: [PlaySource, number][] = [
    ['recommendation', 0.31], ['playlist', 0.24], ['search', 0.17], ['artist', 0.11], ['album', 0.07], ['chart', 0.05], ['library', 0.03], ['share', 0.02],
  ];
  const cities: [string, string, number][] = [
    ['UZ', 'Toshkent', 0.38], ['UZ', 'Samarqand', 0.11], ['UZ', 'Farg‘ona', 0.08], ['UZ', 'Andijon', 0.07], ['UZ', 'Namangan', 0.065], ['UZ', 'Buxoro', 0.05],
    ['UZ', 'Qarshi', 0.04], ['UZ', 'Nukus', 0.03], ['RU', 'Moskva', 0.06], ['KZ', 'Shymkent', 0.025], ['TR', 'Istanbul', 0.015], ['KR', 'Seul', 0.012],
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
    geography: cities.map(([country, city, w]) => ({ country, city, listeners: Math.round(listeners * w), streams: Math.round(streams * w * 1.1) })),
    devices: [
      { device: 'android', share: 0.64 },
      { device: 'ios', share: 0.23 },
      { device: 'web', share: 0.13 },
    ],
  };
}

// ---------- Relizlar ----------
export function mockReleases(label: boolean): ReleaseSummary[] {
  const base: Omit<ReleaseSummary, 'artistName' | 'artistId'>[] = [
    { id: 'rel-1', title: 'Samarqand tunlari', type: 'album', status: 'published', coverUrl: null, trackCount: 11, releaseDate: '2026-09-12', updatedAt: '2026-09-12T08:00:00Z', rejectionReason: null, streams: 1284500 },
    { id: 'rel-2', title: 'Bahor kuyi', type: 'single', status: 'published', coverUrl: null, trackCount: 1, releaseDate: '2026-05-03', updatedAt: '2026-05-03T08:00:00Z', rejectionReason: null, streams: 932110 },
    { id: 'rel-3', title: 'Yangi yil kechasi', type: 'single', status: 'scheduled', coverUrl: null, trackCount: 1, releaseDate: '2026-12-31', updatedAt: '2026-12-18T14:10:00Z', rejectionReason: null, streams: 0 },
    { id: 'rel-4', title: 'Shamol', type: 'ep', status: 'in_review', coverUrl: null, trackCount: 4, releaseDate: '2027-01-15', updatedAt: '2026-12-21T10:42:00Z', rejectionReason: null, streams: 0 },
    { id: 'rel-5', title: 'Ona (akustik)', type: 'single', status: 'rejected', coverUrl: null, trackCount: 1, releaseDate: null, updatedAt: '2026-12-10T16:05:00Z', rejectionReason: "Muqova o'lchami 3000x3000 dan kichik (1600x1600). Iltimos, yuqori sifatli muqova yuklang.", streams: 0 },
    { id: 'rel-6', title: 'Ishonch', type: 'single', status: 'processing', coverUrl: null, trackCount: 1, releaseDate: '2027-01-20', updatedAt: '2026-12-22T09:15:00Z', rejectionReason: null, streams: 0 },
    { id: 'rel-7', title: 'Nomsiz qoralama', type: 'ep', status: 'draft', coverUrl: null, trackCount: 2, releaseDate: null, updatedAt: '2026-12-20T19:30:00Z', rejectionReason: null, streams: 0 },
    { id: 'rel-8', title: 'Eski qo‘shiqlar', type: 'compilation', status: 'taken_down', coverUrl: null, trackCount: 9, releaseDate: '2025-11-01', updatedAt: '2026-08-01T12:00:00Z', rejectionReason: null, streams: 210450 },
  ];
  const artists = label
    ? [
        ['art-nurafshon', 'Nurafshon'],
        ['art-kamron', 'Kamron Saidov'],
        ['art-samo', 'Samo Band'],
        ['art-malika', 'Malika Oydin'],
      ]
    : [['art-nurafshon', 'Nurafshon']];
  const list = base.map((r, i) => ({ ...r, artistId: artists[i % artists.length][0], artistName: artists[i % artists.length][1] }));
  if (label)
    list.push(
      { id: 'rel-9', title: 'Tumaris', type: 'single', status: 'published', coverUrl: null, trackCount: 1, releaseDate: '2026-10-20', updatedAt: '2026-10-20T08:00:00Z', rejectionReason: null, streams: 455300, artistId: 'art-malika', artistName: 'Malika Oydin' },
      { id: 'rel-10', title: 'Yo‘llar', type: 'album', status: 'in_review', coverUrl: null, trackCount: 8, releaseDate: '2027-02-01', updatedAt: '2026-12-22T07:50:00Z', rejectionReason: null, streams: 0, artistId: 'art-samo', artistName: 'Samo Band' },
    );
  return list;
}

export const GENRES = [
  { id: 'estrada', names: { 'uz-Latn': "O'zbek estradasi", ru: 'Узбекская эстрада', en: 'Uzbek pop' } },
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
    { artistId: 'art-nurafshon', name: 'Nurafshon', avatarUrl: null, verified: true, status: 'active', joinedAt: '2025-02-10', monthlyListeners: 184200, releases: 12, permissions: { canUpload: true, canEditProfile: true, canViewRevenue: true } },
    { artistId: 'art-kamron', name: 'Kamron Saidov', avatarUrl: null, verified: false, status: 'active', joinedAt: '2026-04-02', monthlyListeners: 61300, releases: 4, permissions: { canUpload: false, canEditProfile: true, canViewRevenue: false } },
    { artistId: 'art-samo', name: 'Samo Band', avatarUrl: null, verified: true, status: 'active', joinedAt: '2024-11-21', monthlyListeners: 97450, releases: 7, permissions: { canUpload: true, canEditProfile: false, canViewRevenue: true } },
    { artistId: 'art-malika', name: 'Malika Oydin', avatarUrl: null, verified: true, status: 'active', joinedAt: '2025-08-30', monthlyListeners: 142800, releases: 9, permissions: { canUpload: true, canEditProfile: true, canViewRevenue: false } },
    { artistId: 'art-sardor', name: 'Sardor Mirzo', avatarUrl: null, verified: false, status: 'invited', joinedAt: null, monthlyListeners: 0, releases: 0, permissions: { canUpload: false, canEditProfile: false, canViewRevenue: false } },
  ];
}

export function mockTeam(): LabelTeamMember[] {
  return [
    { userId: 'u1', name: 'Azamat Rahimov', phone: '+998901234567', email: 'azamat@oltinnota.uz', role: 'owner', status: 'active', addedAt: '2024-10-01' },
    { userId: 'u2', name: 'Shahlo Ergasheva', phone: '+998935551122', email: 'shahlo@oltinnota.uz', role: 'manager', status: 'active', addedAt: '2025-01-15' },
    { userId: 'u3', name: 'Dilnoza Karimova', phone: '+998977003344', email: null, role: 'viewer', status: 'active', addedAt: '2025-06-20' },
    { userId: 'u4', name: 'Bekzod Usmonov', phone: '+998909998877', email: null, role: 'manager', status: 'invited', addedAt: '2026-12-20' },
  ];
}

export function mockStatements(): RevenueStatement[] {
  const months = ['2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06'];
  return months.map((period, i) => ({
    period,
    countedStreams: Math.round(140000 - i * 14000 + (i % 2) * 6100),
    totalPlatformStreams: 48_200_000 - i * 3_100_000,
    sharePercent: 0,
    grossUzs: 0,
    netUzs: 0,
    status: i === 0 ? 'open' : 'calculated',
  }));
}

const CONTRACT_BODY = `ZORNAVO PLATFORMASIDA KONTENT JOYLASHTIRISH BO'YICHA LITSENZIYA SHARTNOMASI (OFERTA)

1. Umumiy qoidalar
1.1. Ushbu shartnoma Zornavo platformasi (keyingi o'rinlarda — "Platforma") va kontent egasi (keyingi o'rinlarda — "Litsenziar") o'rtasida tuziladi.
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
    { id: 'ctr-license-v3', templateCode: 'license', title: 'Litsenziya shartnomasi (oferta)', version: 3, status: 'pending', signedAt: null, textHash: null, body: CONTRACT_BODY },
    { id: 'ctr-license-v2', templateCode: 'license', title: 'Litsenziya shartnomasi (oferta)', version: 2, status: 'superseded', signedAt: '2026-02-11T10:21:00Z', textHash: 'sha256:9f2c…a41e', body: CONTRACT_BODY },
    { id: 'ctr-privacy-v1', templateCode: 'data', title: "Shaxsiy ma'lumotlarni qayta ishlashga rozilik", version: 1, status: 'signed', signedAt: '2026-02-11T10:19:00Z', textHash: 'sha256:1b7d…0c93', body: CONTRACT_BODY },
  ];
}

export function mockInvitations(): LabelInvitation[] {
  return [
    { id: 'inv-1', labelId: 'lbl-oltin-nota', labelName: 'Oltin Nota Records', invitedAt: '2026-12-20T15:00:00Z', permissions: { canUpload: true, canEditProfile: true, canViewRevenue: false }, status: 'pending' },
    { id: 'inv-2', labelId: 'lbl-sharq', labelName: 'Sharq Sadolari', invitedAt: '2026-10-02T09:00:00Z', permissions: { canUpload: false, canEditProfile: false, canViewRevenue: false }, status: 'declined' },
  ];
}

export function mockComments(): FanComment[] {
  const rows: [string, string, string, number, boolean][] = [
    ['Samarqand tunlari', 'Sherzod', "Bu qo'shiqni har kuni ishga ketayotib eshitaman. Rahmat! 🔥", 124, false],
    ['Bahor kuyi', 'Gulnora', 'Konsertingiz qachon Toshkentda bo‘ladi?', 41, true],
    ['Samarqand tunlari', 'Ulug‘bek', "Albomdagi 4-trek eng zo'ri. Klip ham chiqaring iltimos", 88, false],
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
    reply: replied ? { body: 'Tez orada e’lon qilamiz, kuzatib boring!', createdAt: '2026-12-21T09:00:00Z' } : null,
  }));
}

export const INITIAL_BANK: MaskedBankDetails | null = { holderName: 'NURAFSHON XXX', bankName: 'Kapitalbank', accountMasked: '•••• •••• •••• 4821', updatedAt: '2026-06-02T12:00:00Z' };
