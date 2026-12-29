/**
 * `StudioGapsApi` mock qatlami (faqat dev/demo build). Reliz tafsilotlari mock katalogdan yasaladi;
 * o'zgarishlar xotirada saqlanadi va sahifa yangilanganda tiklanadi.
 */
import type {
  ArtistClaim,
  Balance,
  ItemStats,
  LabelProfile,
  MyInvitation,
  PayoutRequestInfo,
  ReleaseDetail,
  ReleaseSummary,
  Revision,
  StudioApplication,
  StudioTrack,
} from '@zornavo/shared';
import { mockDelay, mockError } from '@zornavo/panel-ui';
import {
  LABEL,
  LABEL_SHARQ,
  MOCK_LEFT_LABELS,
  mid,
  mockCatalog,
  mockContext,
  type Persona,
} from './mock-data';
import { canEditSplits } from './permissions';
import type { SentInvitation, StudioGapsApi } from './api-gaps';

/** Mock trek id: reliz id'sidan hosil qilingan UUID ko'rinishidagi qiymat. */
const tid = (rel: string, i: number) =>
  `00000000-0000-4${rel.slice(-3)}-9${String(i).padStart(3, '0')}-${rel.slice(24)}`;
const iso = (d: string) => new Date(d).toISOString();

const TRACK_TITLES = [
  'Samarqand tunlari',
  'Yulduzlar',
  'Sog‘inch',
  'Bahor kuyi',
  'Ona',
  'Yo‘l',
  'Kuz',
  'Oydin kecha',
  'Tong',
  'Shamol',
  'Navo',
];
const LRC = `[00:12.40]Tong otganda shahrim uyg'onadi
[00:17.85]Ko'chalarda bahor hidi kezadi
[00:23.10]Sening ovozing yodimga tushadi
[00:28.60]Yuragimda bir kuy qoladi`;

function toDetail(r: ReleaseSummary): ReleaseDetail {
  const live = r.status === 'published' || r.status === 'scheduled';
  const n = Math.min(r.trackCount, 8);
  const tracks: StudioTrack[] = Array.from({ length: n }, (_, i) => ({
    id: tid(r.id, i),
    position: i + 1,
    discNumber: 1,
    title: n === 1 ? r.title : TRACK_TITLES[i % TRACK_TITLES.length],
    version: null,
    status: r.status,
    durationMs: 180_000 + i * 17_000,
    explicit: false,
    isrc: live ? `UZ-ZRN-26-${String(10 + i).padStart(5, '0')}` : null,
    language: 'uz',
    audio: { uploadId: `${tid(r.id, i)}-a`, status: 'ready', fileName: `track-${i + 1}.wav` },
    credits: [{ role: 'performer', name: r.artistName, artistId: r.artistId }],
    featuredArtistIds: [],
    moodIds: [],
    activities: [],
    lyrics:
      i === 0
        ? [
            {
              language: 'uz-Latn',
              plainText: LRC.replace(/\[[^\]]+\]/g, ''),
              syncedLrc: LRC,
              lineCount: 4,
              updatedAt: r.updatedAt,
            },
          ]
        : [],
    splits: r.labelId
      ? [
          {
            id: `${tid(r.id, i)}-s1`,
            holderType: 'label',
            artistId: null,
            labelId: r.labelId,
            holderName: r.labelName ?? '',
            shareBps: 7000,
            validFrom: iso(r.updatedAt),
          },
          {
            id: `${tid(r.id, i)}-s2`,
            holderType: 'artist',
            artistId: r.artistId,
            labelId: null,
            holderName: r.artistName,
            shareBps: 3000,
            validFrom: iso(r.updatedAt),
          },
        ]
      : [],
  }));
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    status: r.status,
    primaryArtist: { id: r.artistId, name: r.artistName },
    publisherLabel: r.labelId ? { id: r.labelId, name: r.labelName ?? '' } : null,
    genreId: 'estrada',
    language: 'uz',
    cover: r.status === 'draft' ? null : { uploadId: `${r.id}-cover`, url: null },
    releaseDate: r.releaseDate,
    releaseAt: r.status === 'scheduled' && r.releaseDate ? `${r.releaseDate}T00:00:00+05:00` : null,
    earlyAccessAt: null,
    copyrightLine: `© 2026 ${r.artistName}`,
    phonographicLine: null,
    upc: live ? '4780000000017' : null,
    description: null,
    explicit: false,
    tracks,
    availability:
      r.id === mid(1)
        ? { mode: 'exclude', territories: ['RU'], startsAt: null, endsAt: null }
        : null,
    rejectionReason: r.rejectionReason,
    pendingRevision: null,
    takedownRequested: false,
    editable: r.status === 'draft' || r.status === 'rejected',
    submittedAt: r.status === 'draft' ? null : iso(r.updatedAt),
    publishedAt: live || r.status === 'taken_down' ? iso(r.releaseDate ?? r.updatedAt) : null,
    updatedAt: r.updatedAt,
  };
}

function stats(id: string, title: string, range: string): ItemStats {
  const days = range === '7d' ? 7 : range === '90d' ? 90 : range === '365d' ? 365 : 28;
  const seed = id.charCodeAt(id.length - 1);
  const series = Array.from({ length: days }, (_, i) => {
    const d = new Date(Date.UTC(2026, 11, 22) - (days - 1 - i) * 86400_000)
      .toISOString()
      .slice(0, 10);
    const streams = Math.round(900 + 400 * Math.sin((i + seed) / 3) + i * 12);
    return { date: d, streams, listeners: Math.round(streams * 0.62) };
  });
  const total = series.reduce((a, x) => a + x.streams, 0);
  return {
    id,
    title,
    totals: {
      streams: total,
      listeners: Math.round(total * 0.41),
      likes: Math.round(total * 0.06),
      playlistAdds: Math.round(total * 0.03),
    },
    series,
    sources: [
      { source: 'playlist', streams: Math.round(total * 0.38) },
      { source: 'search', streams: Math.round(total * 0.24) },
      { source: 'recommendation', streams: Math.round(total * 0.21) },
      { source: 'artist', streams: Math.round(total * 0.17) },
    ],
    cities: [
      { city: 'Toshkent', streams: Math.round(total * 0.46) },
      { city: 'Samarqand', streams: Math.round(total * 0.14) },
      { city: 'Namangan', streams: Math.round(total * 0.09) },
      { city: 'Buxoro', streams: Math.round(total * 0.07) },
    ],
    countries: [{ country: 'UZ', streams: Math.round(total * 0.88) }],
  };
}

function invitationsFor(persona: Persona): MyInvitation[] {
  const member = (
    id: string,
    labelName: string,
    role: MyInvitation['role'],
    status: MyInvitation['status'] = 'pending',
  ): MyInvitation => ({
    id,
    type: 'member',
    labelId: 'lbl-navo',
    labelName,
    role,
    permissions: null,
    message: null,
    invitedAt: '2026-12-21T09:30:00Z',
    expiresAt: '2027-01-04T09:30:00Z',
    status,
  });
  if (persona === 'artist' || persona === 'artist_signed' || persona === 'both')
    return [
      {
        id: 'inv-1',
        type: 'artist',
        labelId: 'lbl-navo',
        labelName: 'Navo Music',
        role: null,
        permissions: { canUpload: true, canEditProfile: true, canViewRevenue: false },
        message: 'Salom! Yangi albomingizni birga chiqarishni taklif qilamiz.',
        invitedAt: '2026-12-20T15:00:00Z',
        expiresAt: '2027-01-03T15:00:00Z',
        status: 'pending',
      },
      {
        id: 'inv-2',
        type: 'artist',
        labelId: LABEL_SHARQ.id,
        labelName: LABEL_SHARQ.name,
        role: null,
        permissions: { canUpload: false, canEditProfile: false, canViewRevenue: false },
        message: null,
        invitedAt: '2026-10-02T09:00:00Z',
        expiresAt: '2026-10-16T09:00:00Z',
        status: 'declined',
      },
    ];
  if (persona === 'label_owner' || persona === 'label_viewer')
    return [member('inv-3', LABEL_SHARQ.name, 'manager')];
  if (persona === 'listener') return [member('inv-4', LABEL.name, 'viewer')];
  return [];
}

/** Havola-taklif (mock): leybl xodimi sifatida. */
const tokenInvitation = (): MyInvitation => ({
  id: 'inv-token',
  type: 'member',
  labelId: LABEL.id,
  labelName: LABEL.name,
  role: 'manager',
  permissions: null,
  message: null,
  invitedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 14 * 86400_000).toISOString(),
  status: 'pending',
});

/** Leybl yuborgan takliflar (mock): roster/jamoa taklifi ham shu ro'yxatga yoziladi — API bilan bir xil. */
const sent: SentInvitation[] = [
  {
    id: 'sent-1',
    type: 'artist' as const,
    phone: '+998901112233',
    email: null,
    artistId: null,
    role: null,
    status: 'pending' as const,
    createdAt: '2026-12-19T10:00:00Z',
    expiresAt: '2027-01-02T10:00:00Z',
  },
  {
    id: 'sent-2',
    type: 'member' as const,
    phone: '+998909998877',
    email: null,
    artistId: null,
    role: 'manager' as const,
    status: 'pending' as const,
    createdAt: '2026-12-20T10:00:00Z',
    expiresAt: '2027-01-03T10:00:00Z',
  },
  {
    id: 'sent-3',
    type: 'artist' as const,
    phone: null,
    email: 'samo@band.uz',
    artistId: null,
    role: null,
    status: 'accepted' as const,
    createdAt: '2026-11-01T10:00:00Z',
    expiresAt: '2026-11-15T10:00:00Z',
  },
];
export function recordMockInvitation(inv: {
  type: 'artist' | 'member';
  phone: string | null;
  role?: SentInvitation['role'];
}): SentInvitation {
  const now = Date.now();
  const s: SentInvitation = {
    id: `sent-${now}-${sent.length}`,
    type: inv.type,
    phone: inv.phone,
    email: null,
    artistId: null,
    role: inv.role ?? null,
    status: 'pending',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 14 * 86_400_000).toISOString(),
  };
  sent.unshift(s);
  return s;
}

export function mockGapsApi(persona: () => Persona): StudioGapsApi {
  const releases = new Map<string, ReleaseDetail>();
  const revisions = new Map<string, Revision[]>();
  const invitations = new Map<Persona, MyInvitation[]>();
  const claims: ArtistClaim[] = [];
  let label: LabelProfile = {
    id: LABEL.id,
    name: LABEL.name,
    legalName: '"Oltin Nota" MChJ',
    description:
      "2014-yildan beri o'zbek estradasi va zamonaviy pop san'atkorlari bilan ishlaymiz.",
    website: 'https://oltinnota.uz',
    contactEmail: 'info@oltinnota.uz',
    contactPhone: '+998712000000',
    countryCode: 'UZ',
    logoUrl: null,
    bannerUrl: null,
    socials: { instagram: 'https://instagram.com/oltinnota', telegram: 'https://t.me/oltinnota' },
    verified: true,
    status: 'active',
    role: 'owner',
  };
  let balance: Balance = {
    availableUzs: 1_250_000,
    heldUzs: 80_000,
    pendingPayoutUzs: 0,
    minPayoutUzs: 100_000,
    currency: 'UZS',
  };
  const payouts: PayoutRequestInfo[] = [
    {
      id: 'po-1',
      amountUzs: 400_000,
      status: 'paid',
      accountMasked: '•••• •••• •••• 4821',
      createdAt: '2026-10-05T09:00:00Z',
      reviewedAt: '2026-10-07T12:00:00Z',
      rejectionReason: null,
    },
    {
      id: 'po-2',
      amountUzs: 150_000,
      status: 'rejected',
      accountMasked: '•••• •••• •••• 4821',
      createdAt: '2026-08-02T09:00:00Z',
      reviewedAt: '2026-08-03T12:00:00Z',
      rejectionReason: 'Rekvizitlar mos kelmadi',
    },
  ];

  const load = async (id: string): Promise<ReleaseDetail> => {
    if (!releases.has(id)) {
      const r = mockCatalog().find((x) => x.id === id);
      if (!r) return mockError(404, 'NOT_FOUND', 'Release not found');
      releases.set(id, toDetail(r));
    }
    return releases.get(id)!;
  };
  const mutate = async (id: string, fn: (r: ReleaseDetail) => ReleaseDetail) => {
    const r = fn(structuredClone(await load(id)));
    releases.set(id, { ...r, updatedAt: new Date().toISOString() });
    return mockDelay(releases.get(id)!, 400);
  };
  const myInv = () => {
    const p = persona();
    if (!invitations.has(p)) invitations.set(p, invitationsFor(p));
    return invitations.get(p)!;
  };
  const respond = async (id: string, status: 'accepted' | 'declined') => {
    const inv = myInv().find((i) => i.id === id);
    if (!inv) return mockError(404, 'NOT_FOUND', 'Invitation not found');
    if (inv.status !== 'pending') return mockError(409, 'INVITATION_NOT_PENDING', 'Not pending');
    inv.status = status;
    return mockDelay({ ...inv }, 400);
  };

  return {
    getRelease: async (id) => mockDelay(await load(id), 250),
    saveLyrics: (rid, tId, body) =>
      mutate(rid, (r) => ({
        ...r,
        tracks: r.tracks.map((t) =>
          t.id === tId
            ? {
                ...t,
                lyrics: [
                  {
                    language: body.language,
                    plainText: body.plainText ?? null,
                    syncedLrc: body.syncedLrc ?? null,
                    lineCount: body.syncedLrc
                      ? body.syncedLrc.split('\n').filter((l) => /^\[\d/.test(l)).length
                      : 0,
                    updatedAt: new Date().toISOString(),
                  },
                ],
              }
            : t,
        ),
      })),
    saveSplits: async (rid, tId, splits) => {
      // API kabi: faqat huquq egasining egasi (leybl egasi / artist profili egasi).
      if (!canEditSplits(mockContext(persona(), false), await load(rid)))
        return mockError(
          403,
          'SPLIT_OWNER_REQUIRED',
          'Only the rights holder owner can change splits',
        );
      return mutate(rid, (r) => ({
        ...r,
        tracks: r.tracks.map((t) =>
          t.id === tId
            ? {
                ...t,
                splits: splits.map((s, i) => ({
                  id: `${tId}-s${i}-${Date.now()}`,
                  holderType: s.holderType,
                  artistId: s.artistId ?? null,
                  labelId: s.labelId ?? null,
                  holderName:
                    s.holderType === 'label'
                      ? s.labelId === LABEL.id
                        ? LABEL.name
                        : s.labelId === LABEL_SHARQ.id
                          ? LABEL_SHARQ.name
                          : (r.publisherLabel?.name ?? '')
                      : (t.credits.find((c) => c.artistId === s.artistId)?.name ??
                        r.primaryArtist.name),
                  shareBps: s.shareBps,
                  validFrom: new Date().toISOString(),
                })),
              }
            : t,
        ),
      }));
    },
    setAvailability: (rid, body) =>
      mutate(rid, (r) => ({
        ...r,
        availability: body
          ? {
              mode: body.mode,
              territories: body.territories,
              startsAt: body.startsAt ?? null,
              endsAt: body.endsAt ?? null,
            }
          : null,
      })),
    revisions: async (rid) => mockDelay(revisions.get(rid) ?? []),
    createAlbumRevision: async (rid) => {
      const list = revisions.get(rid) ?? [];
      const rev: Revision = {
        id: `${rid.slice(0, 30)}r${list.length}`,
        entityType: 'album',
        entityId: rid,
        revision: list.length + 1,
        status: 'pending_review',
        moderationItemId: null,
        createdAt: new Date().toISOString(),
      };
      revisions.set(rid, [rev, ...list]);
      await mutate(rid, (r) => ({
        ...r,
        pendingRevision: { id: rev.id, status: rev.status, createdAt: rev.createdAt },
      }));
      return mockDelay(rev, 300);
    },
    createTrackRevision: async (tId) => {
      const rid = [...releases.values()].find((r) => r.tracks.some((t) => t.id === tId))?.id ?? '';
      const list = revisions.get(rid) ?? [];
      const rev: Revision = {
        id: `${tId.slice(0, 30)}t${list.length}`,
        entityType: 'track',
        entityId: tId,
        revision: list.length + 1,
        status: 'pending_review',
        moderationItemId: null,
        createdAt: new Date().toISOString(),
      };
      revisions.set(rid, [rev, ...list]);
      return mockDelay(rev, 300);
    },
    requestTakedown: async (rid) => {
      await mutate(rid, (r) => ({ ...r, takedownRequested: true }));
    },
    releaseStats: async (rid, range) => mockDelay(stats(rid, (await load(rid)).title, range), 350),
    trackStats: async (tId, range) => mockDelay(stats(tId, '', range), 350),

    myInvitations: async () => mockDelay(myInv().map((i) => ({ ...i }))),
    acceptInvitation: (id) => respond(id, 'accepted'),
    declineInvitation: (id) => respond(id, 'declined'),
    previewInvitationToken: async (token) => {
      if (token.startsWith('expired')) return mockError(409, 'INVITATION_EXPIRED', 'Expired');
      return mockDelay<MyInvitation>({ ...tokenInvitation(), status: 'pending' }, 250);
    },
    acceptInvitationToken: async (token) => {
      if (token.startsWith('expired')) return mockError(409, 'INVITATION_EXPIRED', 'Expired');
      return mockDelay<MyInvitation>({ ...tokenInvitation(), status: 'accepted' }, 500);
    },
    sentInvitations: async () => mockDelay(sent.map((s) => ({ ...s }))),
    revokeInvitation: async (id) => {
      const s = sent.find((x) => x.id === id);
      if (!s || s.status !== 'pending')
        return mockError(409, 'INVITATION_NOT_PENDING', 'Not pending');
      (s as { status: string }).status = 'revoked';
      return mockDelay(undefined, 300);
    },
    labelProfile: async () =>
      mockDelay({ ...label, role: persona() === 'label_viewer' ? 'viewer' : 'owner' }),
    updateLabelProfile: async (body) => {
      label = {
        ...label,
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.website !== undefined ? { website: body.website || null } : {}),
        ...(body.contactEmail !== undefined ? { contactEmail: body.contactEmail } : {}),
        ...(body.contactPhone !== undefined ? { contactPhone: body.contactPhone } : {}),
        ...(body.socials ? { socials: body.socials } : {}),
      };
      return mockDelay({ ...label }, 500);
    },
    leaveLabel: async (labelId) => {
      MOCK_LEFT_LABELS.add(labelId);
      return mockDelay(undefined, 400);
    },

    applications: async () => {
      const apps: StudioApplication[] =
        persona() === 'pending'
          ? [
              {
                id: mid(900),
                kind: 'artist',
                status: 'in_review',
                submittedAt: '2026-12-19T11:20:00Z',
                rejectionReason: null,
                summary: {},
                documentCount: 1,
                artistId: null,
                labelId: null,
                createdAt: '2026-12-19T11:20:00Z',
              },
            ]
          : [];
      return mockDelay(apps);
    },
    resubmitApplication: async (id) =>
      mockDelay<StudioApplication>(
        {
          id,
          kind: 'artist',
          status: 'submitted',
          submittedAt: new Date().toISOString(),
          rejectionReason: null,
          summary: {},
          documentCount: 1,
          artistId: null,
          labelId: null,
          createdAt: new Date().toISOString(),
        },
        700,
      ),
    claimableArtists: async (q) => {
      const all = [
        { id: mid(801), name: 'Yulduz Usmonova (arxiv)', avatarUrl: null, trackCount: 34 },
        { id: mid(802), name: 'Shahzoda Band', avatarUrl: null, trackCount: 12 },
        { id: mid(803), name: 'Javlon Tursunov', avatarUrl: null, trackCount: 3 },
      ];
      return mockDelay(
        all.filter((a) => a.name.toLowerCase().includes(q.toLowerCase())),
        300,
      );
    },
    searchArtists: async (q) =>
      mockDelay(
        ['Dilnoza Karim', 'Sardor Tohir', 'Nur Band', 'Madina Aliyeva', 'DJ Oybek']
          .map((name, i) => ({
            id: mid(900 + i),
            name,
            slug: `mock-${i}`,
            avatarUrl: null,
            verified: i % 2 === 0,
          }))
          .filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase())),
        300,
      ),
    claims: async () => mockDelay([...claims]),
    createClaim: async (body) => {
      if (claims.some((c) => c.artistId === body.artistId && c.status === 'pending'))
        return mockError(409, 'CLAIM_EXISTS', 'Exists');
      const c: ArtistClaim = {
        id: mid(700 + claims.length),
        artistId: body.artistId,
        artistName:
          body.artistId === mid(803)
            ? 'Javlon Tursunov'
            : body.artistId === mid(802)
              ? 'Shahzoda Band'
              : 'Yulduz Usmonova (arxiv)',
        status: 'pending',
        createdAt: new Date().toISOString(),
        decisionNote: null,
      };
      claims.unshift(c);
      return mockDelay(c, 600);
    },

    payoutBalance: async () =>
      mockDelay(
        persona() === 'artist' || persona() === 'label_owner'
          ? { ...balance }
          : { ...balance, availableUzs: 0, heldUzs: 0 },
      ),
    payoutRequests: async () => mockDelay([...payouts]),
    requestPayout: async (amountUzs) => {
      if (amountUzs < balance.minPayoutUzs)
        return mockError(400, 'PAYOUT_BELOW_MINIMUM', 'Below minimum');
      if (amountUzs > balance.availableUzs)
        return mockError(400, 'INSUFFICIENT_BALANCE', 'Insufficient');
      balance = {
        ...balance,
        availableUzs: balance.availableUzs - amountUzs,
        pendingPayoutUzs: balance.pendingPayoutUzs + amountUzs,
      };
      const pr: PayoutRequestInfo = {
        id: `po-${Date.now()}`,
        amountUzs,
        status: 'pending',
        accountMasked: '•••• •••• •••• 4821',
        createdAt: new Date().toISOString(),
        reviewedAt: null,
        rejectionReason: null,
      };
      payouts.unshift(pr);
      return mockDelay(pr, 600);
    },

    moderateComment: async (id, action) =>
      mockDelay({
        id,
        trackId: '',
        trackTitle: '',
        authorName: '',
        authorAvatarUrl: null,
        body: '',
        createdAt: new Date().toISOString(),
        likes: 0,
        reply: null,
        status: action === 'hide' ? 'hidden' : 'visible',
        isPinned: action === 'pin',
        replyCount: 0,
      } as never),
  };
}
