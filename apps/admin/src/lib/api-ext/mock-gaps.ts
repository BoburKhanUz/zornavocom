/** `gapsApi()` mock rejimi: xotiradagi namuna ma'lumotlar (API'siz ko'rish va skrinshotlar uchun). */
import { demoClipUrl } from '../demo-clip';
import type {
  AdvertiserView,
  RoyaltyHoldView,
  RoyaltyRevenueInputView,
  RoyaltyStatementDetail,
  PlatformShareView,
} from '@zornavo/shared';
import type {
  AdminRingtone,
  AdminVideo,
  GapsApi,
  LabelArtistLink,
  ModerationHistoryEntry,
  PickOption,
} from './gaps';

const wait = <T>(v: T, ms = 250) => new Promise<T>((r) => setTimeout(() => r(v), ms));
const nowIso = () => new Date().toISOString();
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const mockId = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`;
async function mockUpload(file: File, onProgress?: (f: number) => void): Promise<string> {
  for (const f of [0.2, 0.5, 0.8, 1]) {
    await wait(null, 120);
    onProgress?.(f);
  }
  if (/fail|xato/i.test(file.name)) throw new Error('network');
  return mockId('ast');
}

const shareMonth = (add: number) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + add, 1)).toISOString().slice(0, 7);
};
const shareHistory = new Map<string, PlatformShareView['history']>([
  [
    'artist:art_1',
    [
      {
        id: 'shr_1',
        month: shareMonth(-2),
        shareBps: 2000,
        note: 'Shartnoma №12',
        createdAt: '2026-10-20T09:00:00.000Z',
      },
    ],
  ],
]);
const shareView = (key: string): PlatformShareView => {
  const history = shareHistory.get(key) ?? [];
  const now = history.find((h) => h.month <= shareMonth(0));
  return {
    standardBps: 3000,
    currentBps: now?.shareBps ?? 3000,
    custom: now?.shareBps != null,
    currentMonth: shareMonth(0),
    nextMonth: shareMonth(1),
    earliestRaiseMonth: shareMonth(2),
    noticeDays: 30,
    standardUpcoming: [],
    history,
  };
};

export const mockGaps = (): GapsApi => {
  const videos: AdminVideo[] = [
    {
      id: 'vid_1',
      title: 'Yor-yor (rasmiy klip)',
      type: 'music_video',
      source: 'youtube',
      youtubeVideoId: 'dQw4w9WgXcQ',
      status: 'published',
      explicit: false,
      viewCount: 128400,
      createdAt: ago(60 * 24 * 12),
      trackId: 'trk_1',
      artist: 'Shahzoda',
      artistId: 'art_1',
      trackTitle: 'Yor-yor',
      thumbnailUrl: null,
    },
    {
      id: 'vid_2',
      title: 'Bahor (jonli ijro)',
      type: 'live',
      source: 'upload',
      youtubeVideoId: null,
      status: 'draft',
      explicit: false,
      viewCount: 0,
      createdAt: ago(60 * 5),
      trackId: null,
      artist: 'Guruh “Bahor”',
      artistId: 'art_2',
      trackTitle: null,
      thumbnailUrl: null,
    },
    {
      id: 'vid_3',
      title: 'Tun (lyric video)',
      type: 'lyric_video',
      source: 'youtube',
      youtubeVideoId: 'aqz-KE-bpKQ',
      status: 'taken_down',
      explicit: true,
      viewCount: 9800,
      createdAt: ago(60 * 24 * 40),
      trackId: 'trk_7',
      artist: 'DJ Temur',
      artistId: 'art_3',
      trackTitle: 'Tun',
      thumbnailUrl: null,
    },
  ];
  const ringtones: AdminRingtone[] = [
    {
      id: 'rt_1',
      title: 'Yor-yor — naqarot',
      status: 'published',
      startMs: 45_000,
      durationMs: 30_000,
      downloadCount: 3120,
      trackId: 'trk_1',
      artist: 'Shahzoda',
      trackTitle: 'Yor-yor',
      trackDurationMs: 215_000,
    },
    {
      id: 'rt_2',
      title: 'Sevgi — kirish',
      status: 'draft',
      startMs: 0,
      durationMs: 20_000,
      downloadCount: 0,
      trackId: 'trk_3',
      artist: 'Sevara Nazarxon',
      trackTitle: 'Sevgi',
      trackDurationMs: 215_000,
    },
  ];
  const advertisers: AdvertiserView[] = [
    {
      id: 'adv_1',
      name: 'Uzum Market',
      legalName: '"UZUM MARKET" MChJ',
      taxId: '309123456',
      contactEmail: 'ads@uzum.example',
      contactPhone: '+998712000000',
      status: 'active',
      campaigns: 3,
      createdAt: ago(60 * 24 * 90),
    } as AdvertiserView,
    {
      id: 'adv_2',
      name: 'Korzinka',
      legalName: null,
      taxId: null,
      contactEmail: null,
      contactPhone: null,
      status: 'pending',
      campaigns: 0,
      createdAt: ago(60 * 24 * 2),
    } as AdvertiserView,
  ];
  const links: LabelArtistLink[] = [
    {
      id: 'la_1',
      labelId: 'lbl_1',
      label: 'Oltin Nota Records',
      artistId: 'art_1',
      artist: 'Shahzoda',
      status: 'active',
      canUpload: true,
      canEditProfile: true,
      canViewRevenue: true,
      startedAt: ago(60 * 24 * 200),
      endedAt: null,
      endedReason: null,
    },
    {
      id: 'la_2',
      labelId: 'lbl_2',
      label: 'Tarona Music',
      artistId: 'art_3',
      artist: 'Sevara Nazarxon',
      status: 'active',
      canUpload: true,
      canEditProfile: false,
      canViewRevenue: false,
      startedAt: ago(60 * 24 * 60),
      endedAt: null,
      endedReason: null,
    },
    {
      id: 'la_3',
      labelId: 'lbl_1',
      label: 'Oltin Nota Records',
      artistId: 'art_5',
      artist: 'Ulug‘bek Rahmatullayev',
      status: 'ended',
      canUpload: true,
      canEditProfile: true,
      canViewRevenue: true,
      startedAt: ago(60 * 24 * 400),
      endedAt: ago(60 * 24 * 30),
      endedReason: 'Shartnoma muddati tugadi',
    },
  ];
  const holds: RoyaltyHoldView[] = [
    {
      id: 'hld_1',
      trackId: 'trk_4',
      trackTitle: 'Oydin kechalar',
      validFrom: ago(60 * 24 * 45),
      validTo: null,
      reason: 'Mualliflik nizosi (takedown #142)',
      claimId: null,
      resolution: null,
      resolvedAt: null,
      heldMinor: '48250000',
      createdAt: ago(60 * 24 * 45),
    },
    {
      id: 'hld_2',
      trackId: 'trk_9',
      trackTitle: 'Navro‘z',
      validFrom: ago(60 * 24 * 100),
      validTo: ago(60 * 24 * 70),
      reason: 'Split kelishmovchiligi',
      claimId: null,
      resolution: 'released',
      resolvedAt: ago(60 * 24 * 69),
      heldMinor: '1200000',
      createdAt: ago(60 * 24 * 100),
    },
  ];
  const ART = [
    'Shahzoda',
    'Sevara Nazarxon',
    'Ozodbek Nazarbekov',
    'Rayhon',
    'DJ Temur',
    'Guruh “Bahor”',
    'Ulug‘bek Rahmatullayev',
  ];
  const TRK = ['Yor-yor', 'Sevgi', 'Bahor', 'Oydin kechalar', 'Tun', 'Navro‘z', 'Samarqand'];
  const filter = (arr: string[], q: string, p: string): PickOption[] =>
    arr
      .map((n, i) => ({
        id: `${p}_${i + 1}`,
        name: n,
        hint: p === 'trk' ? ART[i % ART.length] : undefined,
      }))
      .filter((o) => !q || o.name.toLowerCase().includes(q.toLowerCase()));
  const tickets = new Map<string, Array<{ id: string; filename: string }>>();
  const history: ModerationHistoryEntry[] = [
    {
      id: 'mh_1',
      action: 'comment',
      fromStatus: null,
      toStatus: 'pending',
      reason: null,
      note: 'Avtomatik tekshiruv: ISRC mos',
      moderator: null,
      at: ago(240),
    },
    {
      id: 'mh_2',
      action: 'assign',
      fromStatus: 'pending',
      toStatus: 'in_review',
      reason: null,
      note: null,
      moderator: 'Dilnoza Karimova',
      at: ago(90),
    },
    {
      id: 'mh_3',
      action: 'request_changes',
      fromStatus: 'in_review',
      toStatus: 'changes_requested',
      reason: 'metadata',
      note: 'Muqova o‘lchami kamida 1000×1000 bo‘lsin',
      moderator: 'Dilnoza Karimova',
      at: ago(80),
    },
    {
      id: 'mh_4',
      action: 'escalate',
      fromStatus: 'changes_requested',
      toStatus: 'pending',
      reason: null,
      note: 'Mualliflik huquqi bo‘yicha qo‘shimcha tekshiruv',
      moderator: 'Bobur Aliyev',
      at: ago(30),
    },
  ];
  return {
    issueEnrolmentToken: async () =>
      wait(
        {
          token: 'zv-enrol-7Hq2-MOCK-9fKd-x3Lp-a8Wm-Q1zR',
          expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
        },
        400,
      ),
    requestStaffMfaReset: async () =>
      wait(
        {
          approvalRequired: true as const,
          approvalRequest: { id: mockId('apr'), action: 'staff.mfa_reset', status: 'pending' },
        },
        400,
      ),
    decryptApplication: async (id) =>
      wait(
        id.endsWith('3') || id.endsWith('6') || id.endsWith('9')
          ? {
              id,
              kind: 'label' as const,
              payload: {
                kind: 'label' as const,
                legalName: '"SADO RECORDS" MChJ',
                stir: '307456123',
                directorFullName: 'Rustam Yusupov',
                phone: '+998901112233',
                email: 'info@sado.example',
                legalAddress: 'Toshkent sh., Yunusobod t., 4-mavze, 12-uy',
                bankAccount: '20208000900123456001',
                bankMfo: '00873',
              },
              documents: ['doc_1', 'doc_2'],
              files: [
                {
                  id: 'doc_1',
                  filename: 'guvohnoma.pdf',
                  mimeType: 'application/pdf',
                  sizeBytes: 482_113,
                },
                {
                  id: 'doc_2',
                  filename: 'direktor-pasport.jpg',
                  mimeType: 'image/jpeg',
                  sizeBytes: 1_204_551,
                },
              ],
            }
          : {
              id,
              kind: 'artist' as const,
              payload: {
                kind: 'artist' as const,
                fullName: 'Asal Karimova',
                birthDate: '1998-04-17',
                phone: '+998901234567',
                email: 'asal@example.com',
                pinfl: '31704980123456',
                passportSeries: 'AB1234567',
                address: 'Samarqand sh., Registon ko‘chasi, 5',
                bank: {
                  holderName: 'ASAL KARIMOVA',
                  bankName: 'Kapitalbank',
                  account: '20218000400111222003',
                  mfo: '01018',
                },
              },
              documents: ['doc_1'],
              files: [
                {
                  id: 'doc_1',
                  filename: 'pasport.pdf',
                  mimeType: 'application/pdf',
                  sizeBytes: 731_002,
                },
              ],
            },
        500,
      ),
    applicationDocumentUrl: async () =>
      wait(
        {
          url: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrCjEgMCBvYmoKPDwvVHlwZS9DYXRhbG9nPj4KZW5kb2JqCnRyYWlsZXIKPDwvUm9vdCAxIDAgUj4+CiUlRU9G',
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
        300,
      ),
    decideApplication: async () => wait({ ok: true }),
    videos: async (q) =>
      wait(
        videos
          .filter((v) => !q || v.title.toLowerCase().includes(q.toLowerCase()))
          .map((v) => ({ ...v })),
      ),
    videoPreview: async () =>
      wait({ url: demoClipUrl(), expiresAt: new Date(Date.now() + 60_000).toISOString() }),
    createVideo: async (b) => {
      const v: AdminVideo = {
        id: mockId('vid'),
        title: b.title,
        type: b.type,
        source: b.youtubeUrl ? 'youtube' : 'upload',
        youtubeVideoId: b.youtubeUrl ? 'mock' : null,
        status: !b.publish ? 'draft' : b.youtubeUrl ? 'published' : 'scheduled',
        processing: b.youtubeUrl ? 'ready' : 'processing',
        publishPending: b.publish && !b.youtubeUrl,
        explicit: b.explicit,
        viewCount: 0,
        createdAt: nowIso(),
        trackId: b.trackId ?? null,
        artist: ART[Number(b.artistId.split('_')[1] ?? 1) - 1] ?? '—',
        artistId: b.artistId,
        trackTitle: null,
        thumbnailUrl: null,
      };
      videos.unshift(v);
      return wait(v);
    },
    patchVideo: async (id, b) => {
      const v = videos.find((x) => x.id === id);
      const { youtubeUrl, thumbnailAssetId: _, ...rest } = b;
      if (v) Object.assign(v, rest, youtubeUrl ? { youtubeVideoId: 'mock' } : {});
      return wait({ status: v?.status });
    },
    replaceVideoFile: async (id) => {
      const v = videos.find((x) => x.id === id);
      if (v)
        v.replacement = {
          state: 'processing',
          fileName: 'clip-v2.mp4',
          error: null,
          requestedAt: nowIso(),
        };
      return wait({ id, switched: false });
    },
    ringtones: async (q) =>
      wait(
        ringtones
          .filter((r) => !q || r.title.toLowerCase().includes(q.toLowerCase()))
          .map((r) => ({ ...r })),
      ),
    createRingtone: async (b) => {
      const r: AdminRingtone = {
        id: mockId('rt'),
        title: b.title,
        status: b.publish ? 'published' : 'draft',
        startMs: b.startMs,
        durationMs: b.durationMs,
        downloadCount: 0,
        trackId: b.trackId,
        artist: '—',
        trackTitle: null,
        trackDurationMs: null,
      };
      ringtones.unshift(r);
      return wait(r);
    },
    patchRingtone: async (id, b) => {
      const r = ringtones.find((x) => x.id === id);
      if (r) Object.assign(r, b);
      return wait(r);
    },
    searchArtists: async (q) => wait(filter(ART, q, 'art'), 150),
    searchTracks: async (q) => wait(filter(TRK, q, 'trk'), 150),
    searchAlbums: async (q) =>
      wait(filter(['Bahor (Deluxe)', 'Oltin kuz', 'Navo', 'Yo‘llar'], q, 'alb'), 150),
    searchLabels: async (q) =>
      wait(filter(['Oltin Nota Records', 'Tarona Music', 'Sado Records'], q, 'lbl'), 150),
    uploadMedia: async (_u, file, onProgress) => mockUpload(file, onProgress),
    advertisers: async () => wait(advertisers.map((a) => ({ ...a }))),
    createAdvertiser: async (b) => {
      const a = {
        id: mockId('adv'),
        legalName: null,
        taxId: null,
        contactEmail: null,
        contactPhone: null,
        campaigns: 0,
        createdAt: nowIso(),
        ...b,
      } as AdvertiserView;
      advertisers.push(a);
      return wait(a);
    },
    updateAdvertiser: async (id, b) => {
      const a = advertisers.find((x) => x.id === id)!;
      Object.assign(a, b);
      return wait({ ...a });
    },
    uploadCreative: async (file, onProgress) => mockUpload(file, onProgress),
    deleteCreative: async () => wait(undefined),
    labelArtists: async (labelId) =>
      wait(links.filter((l) => !labelId || l.labelId === labelId).map((l) => ({ ...l }))),
    linkLabelArtist: async (b) => {
      if (
        links.some(
          (l) => l.labelId === b.labelId && l.artistId === b.artistId && l.status === 'active',
        )
      )
        throw Object.assign(new Error('ALREADY_LINKED'), { status: 409, code: 'ALREADY_LINKED' });
      links.unshift({
        id: mockId('la'),
        ...b,
        label:
          ['Oltin Nota Records', 'Tarona Music', 'Sado Records'][
            Number(b.labelId.split('_')[1] ?? 1) - 1
          ] ?? '—',
        artist: ART[Number(b.artistId.split('_')[1] ?? 1) - 1] ?? '—',
        status: 'active',
        startedAt: nowIso(),
        endedAt: null,
        endedReason: null,
      });
      return wait({ ok: true });
    },
    unlinkLabelArtist: async (id, reason) => {
      const l = links.find((x) => x.id === id);
      if (l) Object.assign(l, { status: 'ended', endedAt: nowIso(), endedReason: reason });
      return wait(undefined);
    },
    countersign: async (id) => wait({ id, countersignedAt: nowIso() }),
    platformShares: async () =>
      wait({
        standardBps: 3000,
        holders: [...shareHistory.entries()].flatMap(([key, rows]) => {
          const [holderType, holderId] = key.split(':') as ['artist' | 'label', string];
          const row = rows.find((r) => r.month <= shareMonth(0));
          return row?.shareBps == null ? [] : [{ holderType, holderId, shareBps: row.shareBps }];
        }),
      }),
    platformShare: async (holderType, holderId) => wait(shareView(`${holderType}:${holderId}`)),
    setPlatformShare: async (b) => {
      const key = `${b.holderType}:${b.holderId}`;
      const rows = (shareHistory.get(key) ?? []).filter((r) => r.month !== b.month);
      rows.push({
        id: mockId('shr'),
        month: b.month,
        shareBps: b.shareBps,
        note: b.note ?? null,
        createdAt: nowIso(),
      });
      shareHistory.set(
        key,
        rows.sort((x, y) => (x.month < y.month ? 1 : -1)),
      );
      return wait(shareView(key));
    },
    addRevenueInput: async (periodId, b) =>
      wait({
        id: mockId('rev'),
        periodId,
        ...b,
        description: b.description,
        originalCurrency: 'UZS',
        originalAmountMinor: null,
        fxRate: '1',
        createdAt: nowIso(),
      } as unknown as RoyaltyRevenueInputView),
    statement: async (id) =>
      wait({
        id,
        runId: 'run_1',
        holderType: 'artist',
        holderId: 'art_1',
        holderName: 'Shahzoda',
        countedPlays: 182_340,
        heldPlays: 1_200,
        sharePpm: 41_250,
        platformShareBps: 2_000,
        amountMinor: '1840025000',
        heldAmountMinor: '12000000',
        status: 'draft',
        lines: [
          {
            trackId: 'trk_1',
            trackTitle: 'Yor-yor',
            splitId: null,
            shareBps: 10_000,
            countedPlays: 120_400,
            heldPlays: 0,
            premiumPlays: 30_100,
            amountMinor: '1214500000',
            heldAmountMinor: '0',
          },
          {
            trackId: 'trk_4',
            trackTitle: 'Oydin kechalar',
            splitId: 'spl_1',
            shareBps: 6_000,
            countedPlays: 61_940,
            heldPlays: 1_200,
            premiumPlays: 15_300,
            amountMinor: '625525000',
            heldAmountMinor: '12000000',
          },
        ],
      } as unknown as RoyaltyStatementDetail),
    holds: async (status = 'all') =>
      wait(
        holds
          .filter((h) => status === 'all' || (status === 'open' ? !h.resolution : !!h.resolution))
          .map((h) => ({ ...h })),
      ),
    createHold: async (b) => {
      const h: RoyaltyHoldView = {
        id: mockId('hld'),
        trackId: b.trackId,
        trackTitle: TRK[Number(b.trackId.split('_')[1] ?? 1) - 1] ?? '—',
        validFrom: b.validFrom,
        validTo: b.validTo ?? null,
        reason: b.reason,
        claimId: null,
        resolution: null,
        resolvedAt: null,
        heldMinor: '0',
        createdAt: nowIso(),
      };
      holds.unshift(h);
      return wait({ id: h.id });
    },
    resolveHold: async (id, resolution) => {
      const h = holds.find((x) => x.id === id);
      if (h) Object.assign(h, { resolution, resolvedAt: nowIso() });
      return wait({ ok: true });
    },
    payoutBatchIds: async () => wait(['pay_1', 'pay_2', 'pay_3']),
    markPayoutsFailed: async () => wait({ ok: true }),
    moderationHistory: async () => wait(history.map((h) => ({ ...h }))),
    claimModeration: async () => wait({ ok: true }),
    releaseModeration: async () => wait(undefined),
    merge: async () => wait({ ok: true }, 500),
    uploadSupportAttachment: async (file, onProgress) => {
      const id = await mockUpload(file, onProgress);
      tickets.set(id, [{ id, filename: file.name }]);
      return id;
    },
    supportAttachmentUrl: async () =>
      wait({
        url: 'data:text/plain;charset=utf-8,Zornavo%20mock%20attachment',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    replyTicket: async () => wait({ ok: true }),
    patchTicket: async () => wait({ ok: true }),
    searchStatus: async () => wait({ enabled: true, healthy: true, prefix: 'zv_dev' }),
    reindexSearch: async (entity) => wait({ started: true, entity: entity ?? 'all' }, 400),
    rebuildCharts: async () => wait({ ok: true }, 400),
    recomputeRecommendations: async () => wait({ ok: true }, 400),
    queue: async (name) =>
      wait({ name, waiting: 3, active: 1, failed: 0, delayed: 0, completed: 1240 }),
  };
};
