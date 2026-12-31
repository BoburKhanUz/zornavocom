/**
 * Studio mock qatlami (API'siz namuna ma'lumotlar). FAQAT dev yoki ALLOW_MOCKS_IN_PROD=true bilan
 * yig'ilgan demo build'larda bundle'ga kiradi: `getApi()` uni build vaqtidagi
 * `process.env.ZORNAVO_MOCKS_COMPILED` sharti ostida yuklaydi, production build'da bu modul tushib qoladi.
 */
import {
  PUBLISHER_SCOPE_ALL,
  parseYoutubeId,
  PUBLISHER_SCOPE_INDEPENDENT,
  type ApplicationState,
  type ArtistProfile,
  type LabelTeamMember,
  type MaskedBankDetails,
  type PayoutRequestInfo,
  type ReleaseDraft,
  type ReleaseSummary,
  type StudioRingtone,
  type StudioVideo,
  type TotpSetupResult,
} from '@zornavo/shared';
import { MOCK_SESSION_COOKIE, mockDelay, mockError, readCookie } from '@zornavo/panel-ui';
import {
  GENRES,
  MOODS,
  INITIAL_BANK,
  LABEL,
  MOCK_OTP,
  labelNameOf,
  mockCatalog,
  mockMemberships,
  PERSONAS,
  mockComments,
  mockContext,
  mockContracts,
  mockInvitations,
  mockRoster,
  mockStatements,
  mockLabelArtistRevenue,
  mockStats,
  mockTeam,
  mockUser,
  type Persona,
} from './mock-data';
import { mockRingtones, mockSourceTracks, mockVideos } from './mock-media';
import type { StudioApi } from './api';
import { mockGapsApi, recordMockInvitation } from './mock-api-gaps';

// ---------- Mock qatlam ----------

/** Namuna zaxira kodlar (API formati `abcd-efgh`). */
function mockRecoveryCodes(): string[] {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const pick = () => abc[Math.floor(Math.random() * abc.length)]!;
  return Array.from(
    { length: 10 },
    () => `${Array.from({ length: 4 }, pick).join('')}-${Array.from({ length: 4 }, pick).join('')}`,
  );
}

function currentPersona(): Persona {
  const v = readCookie(MOCK_SESSION_COOKIE);
  return (PERSONAS as string[]).includes(v ?? '') ? (v as Persona) : 'artist';
}

function setMockSession(persona: Persona | null) {
  // Faqat mock rejim: token emas, namuna foydalanuvchi belgisi. Haqiqiy sessiya httpOnly cookie'da.
  document.cookie = persona
    ? `${MOCK_SESSION_COOKIE}=${persona}; path=/; max-age=86400; samesite=strict`
    : `${MOCK_SESSION_COOKIE}=; path=/; max-age=0`;
}

const PERSONA_ARTIST: Partial<Record<Persona, string>> = {
  artist: 'art-nurafshon',
  artist_signed: 'art-kamron',
  both: 'art-azamat',
};

export function mockApi(): StudioApi {
  const db = {
    catalog: mockCatalog(),
    drafts: new Map<string, ReleaseDraft>(),
    profile: {
      id: 'art-nurafshon',
      stageName: 'Nurafshon',
      bio: "Toshkentlik qo'shiqchi va bastakor. O'zbek estradasi va zamonaviy pop uslubida ijod qiladi. 2019-yildan beri sahnada.",
      avatarUrl: null,
      bannerUrl: null,
      socials: {
        instagram: 'https://instagram.com/nurafshon.music',
        telegram: 'https://t.me/nurafshon_music',
        youtube: '',
        tiktok: '',
        website: '',
      },
      verified: true,
      labels: [],
    } as ArtistProfile,
    contracts: mockContracts(),
    invitations: mockInvitations(),
    comments: mockComments(),
    roster: mockRoster(),
    team: mockTeam(),
    bank: INITIAL_BANK as MaskedBankDetails | null,
    // I-1 namoyishi: to'langan va rad etilgan so'rovlar (holat, sabab, to'lov raqami ko'rinishi).
    payoutRequests: [
      {
        id: '00000000-0000-4000-8000-00000000d101',
        amountUzs: 500_000,
        status: 'paid',
        accountMasked: '2020 •••• 0300',
        createdAt: '2026-12-10T09:00:00Z',
        reviewedAt: '2026-12-11T10:00:00Z',
        rejectionReason: null,
        paidAt: '2026-12-12T14:30:00Z',
        paymentReference: 'PP-2026-1212',
      },
      {
        id: '00000000-0000-4000-8000-00000000d102',
        amountUzs: 150_000,
        status: 'rejected',
        accountMasked: '2020 •••• 0300',
        createdAt: '2026-11-20T09:00:00Z',
        reviewedAt: '2026-11-21T10:00:00Z',
        rejectionReason: 'Rekvizitdagi ism shartnomaga mos emas',
        paidAt: null,
        paymentReference: null,
      },
    ] as PayoutRequestInfo[],
    totp: false,
    recovery: { remaining: 0, total: 0, generatedAt: null as string | null },
    /** Hali ishlatilmagan zaxira kodlar (step-up `recovery` — bir martalik, API kabi). */
    recoveryCodes: new Set<string>(),
    pendingTotp: null as TotpSetupResult | null,
    signCodeSent: new Set<string>(),
    videos: mockVideos(),
    ringtones: mockRingtones(),
  };
  const tracks = mockSourceTracks();
  const trackOf = (id: string | null | undefined) => tracks.find((t) => t.id === id) ?? null;
  const findVideo = async (id: string): Promise<StudioVideo> =>
    db.videos.find((v) => v.id === id) ?? mockError(404, 'NOT_FOUND', 'Not found');
  const findRingtone = async (id: string): Promise<StudioRingtone> =>
    db.ringtones.find((r) => r.id === id) ?? mockError(404, 'NOT_FOUND', 'Not found');
  const editable = (s: string) => s === 'draft' || s === 'rejected';
  const persona = () => currentPersona();
  return {
    ...mockGapsApi(persona),
    requestOtp: async () => mockDelay(undefined, 600),
    verifyOtp: async (_phone, code, p) => {
      if (code !== MOCK_OTP) return mockError(400, 'OTP_INVALID', 'Invalid code');
      setMockSession(p ?? 'artist');
      return mockDelay({ mfaRequired: false }, 500);
    },
    emailLogin: async (email, password, p) => {
      if (password.length < 6) return mockError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
      setMockSession(p ?? 'artist');
      return mockDelay({ mfaRequired: false }, 500);
    },
    mfaVerify: async (code) =>
      code.length >= 6
        ? mockDelay(undefined, 300)
        : mockError(400, 'MFA_INVALID_CODE', 'Invalid code'),
    logout: async () => {
      setMockSession(null);
      return mockDelay(undefined, 150);
    },
    me: () => mockDelay(mockUser(persona())),
    context: () => mockDelay(mockContext(persona(), db.totp)),
    submitArtistApplication: async () =>
      mockDelay<ApplicationState>(
        {
          kind: 'artist',
          status: 'submitted',
          submittedAt: new Date().toISOString(),
          rejectionReason: null,
        },
        900,
      ),
    submitLabelApplication: async () =>
      mockDelay<ApplicationState>(
        {
          kind: 'label',
          status: 'submitted',
          submittedAt: new Date().toISOString(),
          rejectionReason: null,
        },
        900,
      ),
    stats: (mode, range, opts) => {
      const pub = opts?.publisher ?? PUBLISHER_SCOPE_ALL;
      const scale =
        mode === 'label' && !opts?.artistId
          ? 3.4
          : pub === PUBLISHER_SCOPE_ALL
            ? 1
            : pub === PUBLISHER_SCOPE_INDEPENDENT
              ? 0.45
              : pub === LABEL.id
                ? 0.4
                : 0.15;
      return mockDelay(mockStats(range, scale, (opts?.artistId?.length ?? 7) + pub.length), 450);
    },
    releases: (mode) => {
      const artistId = PERSONA_ARTIST[persona()] ?? '';
      // API ham shunday cheklaydi: leybl faqat o'z relizlarini, san'atkor faqat o'zinikini ko'radi
      return mockDelay(
        db.catalog.filter((r) =>
          mode === 'label' ? r.labelId === LABEL.id : r.artistId === artistId,
        ),
      );
    },
    genres: () => mockDelay(GENRES),
    moods: () => mockDelay(MOODS),
    getDraft: async (id) => mockDelay(db.drafts.get(id) ?? null, 120),
    saveDraft: async (d) => {
      const saved = { ...d, updatedAt: new Date().toISOString() };
      db.drafts.set(d.id, saved);
      return mockDelay(saved, 350);
    },
    submitRelease: async (input, draftId) => {
      db.drafts.delete(draftId);
      const scheduled = input.releaseDate > new Date().toISOString().slice(0, 10);
      const r: ReleaseSummary = {
        id: `rel-${Date.now()}`,
        title: input.title,
        type: input.type,
        status: 'processing',
        coverUrl: null,
        artistName:
          db.roster.find((a) => a.artistId === input.primaryArtistId)?.name ?? db.profile.stageName,
        artistId: input.primaryArtistId,
        trackCount: input.tracks.length,
        releaseDate: input.releaseDate,
        updatedAt: new Date().toISOString(),
        rejectionReason: null,
        streams: 0,
        labelId: input.publisherLabelId,
        labelName: labelNameOf(input.publisherLabelId),
      };
      void scheduled;
      // Server qoralamasi / rad etilgan reliz qayta yuborilsa — o'sha yozuv yangilanadi (yangi reliz emas)
      const existing = db.catalog.findIndex((x) => x.id === draftId);
      if (existing >= 0) {
        db.catalog[existing] = { ...r, id: draftId, status: 'in_review' };
        return mockDelay(db.catalog[existing], 1200);
      }
      db.catalog.unshift(r);
      return mockDelay(r, 1200);
    },
    profile: () =>
      mockDelay({
        ...db.profile,
        labels: mockMemberships(persona())
          .filter((m) => m.status === 'active')
          .map((m) => ({ id: m.labelId, name: m.labelName })),
      }),
    updateProfile: async (d) => {
      db.profile = { ...db.profile, stageName: d.stageName, bio: d.bio, socials: d.socials };
      return mockDelay(db.profile, 600);
    },
    platformShare: () => {
      const d = new Date();
      const month = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 1));
      return mockDelay({
        currentBps: 3000,
        upcoming: [{ month: month.toISOString().slice(0, 7), shareBps: 3500 }],
      });
    },
    statements: (mode, publisher = PUBLISHER_SCOPE_ALL) => {
      const scopes =
        mode === 'label'
          ? [LABEL.id]
          : [
              null,
              ...mockMemberships(persona())
                .filter((m) => m.permissions.canViewRevenue)
                .map((m) => m.labelId),
            ];
      const pick =
        publisher === PUBLISHER_SCOPE_ALL
          ? scopes
          : scopes.filter((x) =>
              publisher === PUBLISHER_SCOPE_INDEPENDENT ? x === null : x === publisher,
            );
      return mockDelay(mockStatements(pick));
    },
    contracts: () => mockDelay(db.contracts),
    startContractSign: async (id) => {
      db.signCodeSent.add(id);
      return mockDelay(undefined, 700);
    },
    confirmContractSign: async (id, code) => {
      if (code !== MOCK_OTP) return mockError(400, 'OTP_INVALID', 'Invalid code');
      const c = db.contracts.find((x) => x.id === id)!;
      c.status = 'signed';
      c.signedAt = new Date().toISOString();
      c.textHash = 'sha256:4e1a…77bd';
      return mockDelay(c, 600);
    },
    invitations: () => mockDelay(db.invitations),
    respondInvitation: async (id, accept) => {
      const inv = db.invitations.find((i) => i.id === id)!;
      inv.status = accept ? 'accepted' : 'declined';
      return mockDelay(inv);
    },
    contractPdfUrl: async () => mockDelay(null),
    comments: () => mockDelay(db.comments),
    replyComment: async (id, body) => {
      const c = db.comments.find((x) => x.id === id)!;
      c.reply = { body, createdAt: new Date().toISOString() };
      return mockDelay(c);
    },
    roster: () => mockDelay(db.roster),
    labelArtistRevenue: (q) => mockDelay(mockLabelArtistRevenue(q), 400),
    inviteArtist: async (phone, permissions) => {
      if (phone)
        db.roster.push({
          artistId: `art-${Date.now()}`,
          name: phone,
          avatarUrl: null,
          verified: false,
          status: 'invited',
          joinedAt: null,
          monthlyListeners: 0,
          releases: 0,
          permissions,
        });
      recordMockInvitation({ type: 'artist', phone: phone ?? null });
      return mockDelay(
        { inviteUrl: `https://leybl.zornavo.com/join/${Math.random().toString(36).slice(2, 12)}` },
        600,
      );
    },
    updateArtistPermissions: async (id, permissions) => {
      const a = db.roster.find((x) => x.artistId === id)!;
      a.permissions = permissions;
      return mockDelay(a, 300);
    },
    removeArtist: async (id) => {
      db.roster = db.roster.filter((a) => a.artistId !== id);
      return mockDelay(undefined);
    },
    team: () => mockDelay(db.team),
    inviteMember: async (phone, role) => {
      const m: LabelTeamMember = {
        userId: `u${Date.now()}`,
        name: phone,
        phone,
        email: null,
        role,
        status: 'invited',
        addedAt: new Date().toISOString().slice(0, 10),
      };
      db.team.push(m);
      recordMockInvitation({ type: 'member', phone, role });
      return mockDelay(m, 500);
    },
    updateMemberRole: async (id, role) => {
      const m = db.team.find((x) => x.userId === id)!;
      m.role = role;
      return mockDelay(m, 300);
    },
    removeMember: async (id) => {
      db.team = db.team.filter((m) => m.userId !== id);
      return mockDelay(undefined);
    },
    bankDetails: () => mockDelay(db.bank),
    updateBankDetails: async (d) => {
      db.bank = {
        holderName: d.holderName.toUpperCase(),
        bankName: d.bankName,
        accountMasked: `•••• •••• •••• ${d.account.slice(-4)}`,
        updatedAt: new Date().toISOString(),
        status: 'pending_verification',
      };
      return mockDelay(db.bank, 700);
    },
    platformFreeMode: () => mockDelay(true),
    telegramFirst: () => mockDelay(true),
    payoutBalance: async () => {
      const pending = db.payoutRequests
        .filter(
          (r) => r.status === 'pending' || r.status === 'approved' || r.status === 'processing',
        )
        .reduce((a, r) => a + r.amountUzs, 0);
      return mockDelay({
        availableUzs: 0,
        heldUzs: 0,
        pendingPayoutUzs: pending,
        minPayoutUzs: 100_000,
        currency: 'UZS' as const,
      });
    },
    payoutRequests: () => mockDelay(db.payoutRequests),
    requestPayout: async (amountUzs) => {
      if (amountUzs < 100_000) return mockError(400, 'PAYOUT_BELOW_MINIMUM', 'min');
      return mockError(400, 'INSUFFICIENT_BALANCE', 'balance');
    },
    totpSetup: async () => {
      const secret =
        'JBSWY3DPEHPK3PXP' +
        Math.random()
          .toString(36)
          .slice(2, 6)
          .toUpperCase()
          .replace(/[^A-Z2-7]/g, 'Q');
      const setup: TotpSetupResult = {
        factorId: '00000000-0000-4000-8000-000000000001',
        secret,
        otpauthUrl: `otpauth://totp/Zo%CA%BBrNavo%20Studio:${encodeURIComponent(mockUser(persona()).displayName)}?secret=${secret}&issuer=Zo%CA%BBrNavo`,
      };
      db.pendingTotp = setup;
      return mockDelay(setup, 400);
    },
    totpEnable: async (code) => {
      if (!/^\d{6}$/.test(code)) return mockError(400, 'MFA_INVALID_CODE', 'Invalid code');
      db.totp = true;
      const codes = mockRecoveryCodes();
      db.recoveryCodes = new Set(codes);
      db.recovery = {
        remaining: codes.length,
        total: codes.length,
        generatedAt: new Date().toISOString(),
      };
      return mockDelay(codes, 500);
    },
    totpDisable: async () => {
      db.totp = false;
      db.recoveryCodes = new Set();
      db.recovery = { remaining: 0, total: 0, generatedAt: null };
      return mockDelay(undefined, 400);
    },
    recoveryStatus: async () =>
      mockDelay({ mfaEnabled: db.totp, ...db.recovery, lowThreshold: 3 }, 200),
    regenerateRecoveryCodes: async () => {
      if (!db.totp) return mockError(400, 'MFA_NOT_ENROLLED', 'No MFA');
      const codes = mockRecoveryCodes();
      db.recoveryCodes = new Set(codes);
      db.recovery = {
        remaining: codes.length,
        total: codes.length,
        generatedAt: new Date().toISOString(),
      };
      return mockDelay(codes, 400);
    },
    requestStepUpSms: async () => mockDelay(undefined, 300),
    stepUp: async (code, _action, factor = 'sms') => {
      if (factor !== 'recovery') return mockDelay(/^\d{6}$/.test(code), 500);
      // Zaxira kod: faqat 2FA yoqilgan bo'lsa va bir marta (API kabi).
      const ok = db.totp && db.recoveryCodes.delete(code);
      if (ok) db.recovery = { ...db.recovery, remaining: db.recoveryCodes.size };
      return mockDelay(ok, 500);
    },
    videos: (mode) =>
      mockDelay(db.videos.filter((v) => (mode === 'label' ? v.labelId === LABEL.id : true))),
    createVideo: async (input) => {
      const t = trackOf(input.trackId);
      const yt = input.youtubeUrl ? parseYoutubeId(input.youtubeUrl) : null;
      const v: StudioVideo = {
        id: `vid-${Date.now()}`,
        title: input.title,
        description: input.description ?? null,
        type: input.type ?? 'music_video',
        source: yt ? 'youtube' : 'upload',
        status: 'draft',
        processing: yt ? 'ready' : 'pending',
        processingError: null,
        publishPending: false,
        replacement: null,
        youtubeVideoId: yt,
        thumbnailUrl: yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : null,
        durationSec: null,
        explicit: input.explicit ?? false,
        trackId: t?.id ?? null,
        trackTitle: t?.title ?? null,
        albumId: input.albumId ?? t?.albumId ?? null,
        albumTitle: t?.albumTitle ?? null,
        artistId: input.labelId ? null : 'art-nurafshon',
        labelId: input.labelId ?? null,
        viewCount: 0,
        releaseAt: input.releaseAt ?? null,
        publishedAt: null,
        moderationNote: null,
        createdAt: new Date().toISOString(),
      };
      db.videos.unshift(v);
      return mockDelay(v, 500);
    },
    updateVideo: async (id, patch) => {
      const v = await findVideo(id);
      if (!editable(v.status)) return mockError(409, 'VIDEO_NOT_EDITABLE', 'Not editable');
      const { thumbnailUploadId: _thumb, ...rest } = patch;
      Object.assign(v, rest);
      if (patch.trackId !== undefined) v.trackTitle = trackOf(patch.trackId)?.title ?? null;
      return mockDelay({ ...v }, 400);
    },
    submitVideo: async (id) => {
      const v = await findVideo(id);
      if (!editable(v.status)) return mockError(409, 'VIDEO_NOT_EDITABLE', 'Not editable');
      if (v.processing === 'failed') return mockError(409, 'VIDEO_PROCESSING_FAILED', 'Failed');
      Object.assign(v, { status: 'in_review', moderationNote: null });
      return mockDelay({ ...v }, 500);
    },
    replaceVideoFile: async (id) => {
      const v = await findVideo(id);
      if (v.status === 'in_review') return mockError(409, 'VIDEO_NOT_EDITABLE', 'Not editable');
      const live = !editable(v.status);
      if (!live && v.processing !== 'ready')
        Object.assign(v, { processing: 'processing', processingError: null });
      else
        v.replacement = {
          state: live ? 'in_review' : 'processing',
          fileName: 'clip-v2.mp4',
          error: null,
          requestedAt: new Date().toISOString(),
        };
      return mockDelay({ ...v }, 500);
    },
    deleteVideo: async (id) => {
      db.videos = db.videos.filter((v) => v.id !== id);
      return mockDelay(undefined, 300);
    },
    ringtones: () => mockDelay(db.ringtones),
    ringtoneSourceTracks: () => mockDelay(tracks),
    createRingtone: async (input) => {
      const t = trackOf(input.trackId);
      if (t && (input.startMs ?? 0) + (input.durationMs ?? 30_000) > t.durationMs)
        return mockError(400, 'RINGTONE_OUT_OF_RANGE', 'Out of range');
      const r: StudioRingtone = {
        id: `rt-${Date.now()}`,
        title: input.title,
        status: 'draft',
        source: t ? 'track' : 'upload',
        trackId: t?.id ?? null,
        trackTitle: t?.title ?? null,
        artistId: 'art-nurafshon',
        startMs: input.startMs ?? 0,
        durationMs: input.durationMs ?? 30_000,
        processing: 'processing',
        formats: [],
        previewUrl: null,
        downloadCount: 0,
        moderationNote: null,
        createdAt: new Date().toISOString(),
      };
      db.ringtones.unshift(r);
      // Demo: bir necha soniyada "worker" fayllarni tayyorlaydi.
      setTimeout(
        () => Object.assign(r, { processing: 'ready', formats: ['m4r', 'mp3', 'ogg'] }),
        2500,
      );
      return mockDelay({ ...r }, 500);
    },
    updateRingtone: async (id, patch) => {
      const r = await findRingtone(id);
      if (!editable(r.status)) return mockError(409, 'RINGTONE_NOT_EDITABLE', 'Not editable');
      Object.assign(r, patch);
      return mockDelay({ ...r }, 400);
    },
    submitRingtone: async (id) => {
      const r = await findRingtone(id);
      if (!editable(r.status)) return mockError(409, 'RINGTONE_NOT_EDITABLE', 'Not editable');
      if (r.processing !== 'ready') return mockError(409, 'RINGTONE_NOT_READY', 'Not ready');
      Object.assign(r, { status: 'in_review', moderationNote: null });
      return mockDelay({ ...r }, 500);
    },
    deleteRingtone: async (id) => {
      db.ringtones = db.ringtones.filter((r) => r.id !== id);
      return mockDelay(undefined, 300);
    },
  };
}
