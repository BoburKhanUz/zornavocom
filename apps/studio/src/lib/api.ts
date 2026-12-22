/**
 * Studio API klienti: haqiqiy API (`NEXT_PUBLIC_USE_MOCKS=false`) yoki mock qatlam.
 * Barcha javoblar `@zornavo/shared` sxemalari bo'yicha tiplangan.
 */
import { z } from 'zod';
import {
  applicationStateSchema,
  authTokensSchema,
  contractDetailSchema,
  fanCommentSchema,
  labelArtistSchema,
  labelInvitationSchema,
  labelTeamMemberSchema,
  maskedBankDetailsSchema,
  releaseDraftSchema,
  releaseSummarySchema,
  revenueStatementSchema,
  statsOverviewSchema,
  studioContextSchema,
  totpSetupResponseSchema,
  userMeSchema,
  type ArtistApplication,
  type ArtistProfile,
  type ArtistProfileUpdate,
  type BankDetails,
  type ContractDetail,
  type FanComment,
  type LabelApplication,
  type LabelArtist,
  type LabelArtistPermissions,
  type LabelInvitation,
  type LabelMemberRole,
  type LabelTeamMember,
  type MaskedBankDetails,
  type ReleaseDraft,
  type ReleaseInput,
  type ReleaseSummary,
  type RevenueStatement,
  type StatsOverview,
  type StatsRange,
  type StudioContextResponse,
  type TotpSetupResponse,
  type UserMe,
  type ApplicationState,
  type PublisherScope,
  PUBLISHER_SCOPE_ALL,
  PUBLISHER_SCOPE_INDEPENDENT,
  artistProfileSchema,
} from '@zornavo/shared';
import { ApiRequestError, createApiClient, mockDelay, mockError, publicEnv, readCookie, MOCK_SESSION_COOKIE } from '@zornavo/panel-ui';
import {
  GENRES,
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
  mockStats,
  mockTeam,
  mockUser,
  type Persona,
} from './mock-data';
import type { StudioMode } from './mode';

export interface Genre {
  id: string;
  names: Record<'uz-Latn' | 'ru' | 'en', string>;
}

export interface StudioApi {
  requestOtp(phone: string, turnstileToken?: string | null): Promise<void>;
  verifyOtp(phone: string, code: string, persona?: Persona): Promise<void>;
  emailLogin(email: string, password: string, persona?: Persona): Promise<void>;
  logout(): Promise<void>;
  me(): Promise<UserMe>;
  context(): Promise<StudioContextResponse>;
  submitArtistApplication(data: ArtistApplication): Promise<ApplicationState>;
  submitLabelApplication(data: LabelApplication): Promise<ApplicationState>;
  /** `publisher` — san'atkor rejimida 'all' | 'independent' | leybl id. */
  stats(mode: StudioMode, range: StatsRange, opts?: { artistId?: string; publisher?: PublisherScope }): Promise<StatsOverview>;
  releases(mode: StudioMode): Promise<ReleaseSummary[]>;
  genres(): Promise<Genre[]>;
  getDraft(id: string): Promise<ReleaseDraft | null>;
  saveDraft(draft: ReleaseDraft): Promise<ReleaseDraft>;
  submitRelease(input: ReleaseInput, draftId: string): Promise<ReleaseSummary>;
  profile(): Promise<ArtistProfile>;
  updateProfile(data: ArtistProfileUpdate): Promise<ArtistProfile>;
  statements(mode: StudioMode, publisher?: PublisherScope): Promise<RevenueStatement[]>;
  contracts(): Promise<ContractDetail[]>;
  startContractSign(id: string): Promise<void>;
  confirmContractSign(id: string, code: string): Promise<ContractDetail>;
  invitations(): Promise<LabelInvitation[]>;
  respondInvitation(id: string, accept: boolean): Promise<LabelInvitation>;
  comments(): Promise<FanComment[]>;
  replyComment(id: string, body: string): Promise<FanComment>;
  roster(): Promise<LabelArtist[]>;
  inviteArtist(phone: string | undefined, permissions: LabelArtistPermissions): Promise<{ inviteUrl: string }>;
  updateArtistPermissions(artistId: string, permissions: LabelArtistPermissions): Promise<LabelArtist>;
  removeArtist(artistId: string): Promise<void>;
  team(): Promise<LabelTeamMember[]>;
  inviteMember(phone: string, role: LabelMemberRole): Promise<LabelTeamMember>;
  updateMemberRole(userId: string, role: LabelMemberRole): Promise<LabelTeamMember>;
  removeMember(userId: string): Promise<void>;
  bankDetails(): Promise<MaskedBankDetails | null>;
  updateBankDetails(data: BankDetails): Promise<MaskedBankDetails>;
  totpSetup(): Promise<TotpSetupResponse>;
  totpEnable(code: string): Promise<void>;
  totpDisable(code: string): Promise<void>;
  stepUp(code: string, action: string): Promise<boolean>;
}

// ---------- Haqiqiy API ----------
let stepUpToken: string | null = null;

function realApi(): StudioApi {
  const api = createApiClient({
    baseUrl: publicEnv.apiUrl,
    onUnauthorized: () => {
      if (typeof window !== 'undefined' && !location.pathname.startsWith('/login')) location.href = `/login?next=${encodeURIComponent(location.pathname)}&expired=1`;
    },
    getStepUpToken: () => stepUpToken,
  });
  const ok = z.unknown();
  return {
    requestOtp: async (phone, turnstileToken) => void (await api.post('/auth/phone/request', { phone, turnstileToken }, { schema: ok })),
    verifyOtp: async (phone, code) => void (await api.post('/auth/phone/verify', { phone, code }, { schema: authTokensSchema.partial() })),
    emailLogin: async (email, password) => void (await api.post('/auth/email/login', { email, password }, { schema: ok })),
    logout: async () => void (await api.post('/auth/logout', {}, { schema: ok })),
    me: () => api.get('/me', { schema: userMeSchema }),
    context: () => api.get('/studio/context', { schema: studioContextSchema }),
    submitArtistApplication: (d) => api.post('/studio/applications/artist', d, { schema: applicationStateSchema }),
    submitLabelApplication: (d) => api.post('/studio/applications/label', d, { schema: applicationStateSchema }),
    stats: (mode, range, opts) => api.get(`/studio/${mode}/stats`, { query: { range, artistId: opts?.artistId, publisher: opts?.publisher }, schema: statsOverviewSchema }),
    releases: (mode) => api.get(`/studio/${mode}/releases`, { schema: z.array(releaseSummarySchema) }),
    genres: () => api.get('/catalog/genres', { schema: z.array(z.object({ id: z.string(), names: z.object({ 'uz-Latn': z.string(), ru: z.string(), en: z.string() }) })) }),
    getDraft: (id) => api.get(`/studio/drafts/${encodeURIComponent(id)}`, { schema: releaseDraftSchema.nullable() }),
    saveDraft: (d) => api.put(`/studio/drafts/${encodeURIComponent(d.id)}`, d, { schema: releaseDraftSchema }),
    submitRelease: (input, draftId) => api.post('/studio/releases', { ...input, draftId }, { schema: releaseSummarySchema }),
    profile: () => api.get('/studio/artist/profile', { schema: artistProfileSchema }),
    updateProfile: (d) => api.patch('/studio/artist/profile', d, { schema: artistProfileSchema }),
    statements: (mode, publisher) => api.get(`/studio/${mode}/revenue/statements`, { query: { publisher }, schema: z.array(revenueStatementSchema) }),
    contracts: () => api.get('/studio/contracts', { schema: z.array(contractDetailSchema) }),
    startContractSign: async (id) => void (await api.post(`/studio/contracts/${encodeURIComponent(id)}/sign`, { agree: true }, { schema: ok })),
    confirmContractSign: (id, code) => api.post(`/studio/contracts/${encodeURIComponent(id)}/confirm`, { code }, { schema: contractDetailSchema }),
    invitations: () => api.get('/studio/artist/invitations', { schema: z.array(labelInvitationSchema) }),
    respondInvitation: (id, accept) => api.post(`/studio/artist/invitations/${encodeURIComponent(id)}/${accept ? 'accept' : 'decline'}`, {}, { schema: labelInvitationSchema }),
    comments: () => api.get('/studio/artist/comments', { schema: z.array(fanCommentSchema) }),
    replyComment: (id, body) => api.post(`/studio/artist/comments/${encodeURIComponent(id)}/reply`, { body }, { schema: fanCommentSchema }),
    roster: () => api.get('/studio/label/artists', { schema: z.array(labelArtistSchema) }),
    inviteArtist: (phone, permissions) => api.post('/studio/label/artists/invite', { phone, permissions }, { schema: z.object({ inviteUrl: z.string() }) }),
    updateArtistPermissions: (id, permissions) => api.patch(`/studio/label/artists/${encodeURIComponent(id)}`, { permissions }, { schema: labelArtistSchema }),
    removeArtist: async (id) => void (await api.delete(`/studio/label/artists/${encodeURIComponent(id)}`, { schema: ok })),
    team: () => api.get('/studio/label/team', { schema: z.array(labelTeamMemberSchema) }),
    inviteMember: (phone, role) => api.post('/studio/label/team', { phone, role }, { schema: labelTeamMemberSchema }),
    updateMemberRole: (id, role) => api.patch(`/studio/label/team/${encodeURIComponent(id)}`, { role }, { schema: labelTeamMemberSchema }),
    removeMember: async (id) => void (await api.delete(`/studio/label/team/${encodeURIComponent(id)}`, { schema: ok })),
    bankDetails: () => api.get('/studio/payout/bank', { schema: maskedBankDetailsSchema.nullable() }),
    updateBankDetails: (d) => api.put('/studio/payout/bank', d, { schema: maskedBankDetailsSchema, stepUp: true }),
    totpSetup: () => api.post('/me/2fa/setup', {}, { schema: totpSetupResponseSchema }),
    totpEnable: async (code) => void (await api.post('/me/2fa/enable', { code }, { schema: ok })),
    totpDisable: async (code) => void (await api.post('/me/2fa/disable', { code }, { schema: ok, stepUp: true })),
    stepUp: async (code, action) => {
      try {
        const r = await api.post('/auth/step-up', { method: 'sms', code, action }, { schema: z.object({ stepUpToken: z.string() }) });
        stepUpToken = r.stepUpToken;
        return true;
      } catch {
        return false;
      }
    },
  };
}

// ---------- Mock qatlam ----------
function currentPersona(): Persona {
  const v = readCookie(MOCK_SESSION_COOKIE);
  return (PERSONAS as string[]).includes(v ?? '') ? (v as Persona) : 'artist';
}

function setMockSession(persona: Persona | null) {
  // Faqat mock rejim: token emas, namuna foydalanuvchi belgisi. Haqiqiy sessiya httpOnly cookie'da.
  document.cookie = persona ? `${MOCK_SESSION_COOKIE}=${persona}; path=/; max-age=86400; samesite=strict` : `${MOCK_SESSION_COOKIE}=; path=/; max-age=0`;
}

const PERSONA_ARTIST: Partial<Record<Persona, string>> = { artist: 'art-nurafshon', artist_signed: 'art-kamron', both: 'art-azamat' };

function mockApi(): StudioApi {
  const db = {
    catalog: mockCatalog(),
    drafts: new Map<string, ReleaseDraft>(),
    profile: {
      id: 'art-nurafshon',
      stageName: 'Nurafshon',
      bio: "Toshkentlik qo'shiqchi va bastakor. O'zbek estradasi va zamonaviy pop uslubida ijod qiladi. 2019-yildan beri sahnada.",
      avatarUrl: null,
      bannerUrl: null,
      socials: { instagram: 'https://instagram.com/nurafshon.music', telegram: 'https://t.me/nurafshon_music', youtube: '', tiktok: '', website: '' },
      verified: true,
      labels: [],
    } as ArtistProfile,
    contracts: mockContracts(),
    invitations: mockInvitations(),
    comments: mockComments(),
    roster: mockRoster(),
    team: mockTeam(),
    bank: INITIAL_BANK as MaskedBankDetails | null,
    totp: false,
    pendingTotp: null as TotpSetupResponse | null,
    signCodeSent: new Set<string>(),
  };
  const persona = () => currentPersona();
  return {
    requestOtp: async () => mockDelay(undefined, 600),
    verifyOtp: async (_phone, code, p) => {
      if (code !== MOCK_OTP) return mockError(400, 'OTP_INVALID', 'Invalid code');
      setMockSession(p ?? 'artist');
      return mockDelay(undefined, 500);
    },
    emailLogin: async (email, password, p) => {
      if (password.length < 6) return mockError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
      setMockSession(p ?? 'artist');
      return mockDelay(undefined, 500);
    },
    logout: async () => {
      setMockSession(null);
      return mockDelay(undefined, 150);
    },
    me: () => mockDelay(mockUser(persona())),
    context: () => mockDelay(mockContext(persona(), db.totp)),
    submitArtistApplication: async () => mockDelay<ApplicationState>({ kind: 'artist', status: 'submitted', submittedAt: new Date().toISOString(), rejectionReason: null }, 900),
    submitLabelApplication: async () => mockDelay<ApplicationState>({ kind: 'label', status: 'submitted', submittedAt: new Date().toISOString(), rejectionReason: null }, 900),
    stats: (mode, range, opts) => {
      const pub = opts?.publisher ?? PUBLISHER_SCOPE_ALL;
      const scale = mode === 'label' && !opts?.artistId ? 3.4 : pub === PUBLISHER_SCOPE_ALL ? 1 : pub === PUBLISHER_SCOPE_INDEPENDENT ? 0.45 : pub === LABEL.id ? 0.4 : 0.15;
      return mockDelay(mockStats(range, scale, (opts?.artistId?.length ?? 7) + pub.length), 450);
    },
    releases: (mode) => {
      const artistId = PERSONA_ARTIST[persona()] ?? '';
      // API ham shunday cheklaydi: leybl faqat o'z relizlarini, san'atkor faqat o'zinikini ko'radi
      return mockDelay(db.catalog.filter((r) => (mode === 'label' ? r.labelId === LABEL.id : r.artistId === artistId)));
    },
    genres: () => mockDelay(GENRES),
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
        artistName: db.roster.find((a) => a.artistId === input.primaryArtistId)?.name ?? db.profile.stageName,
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
      db.catalog.unshift(r);
      return mockDelay(r, 1200);
    },
    profile: () => mockDelay({ ...db.profile, labels: mockMemberships(persona()).filter((m) => m.status === 'active').map((m) => ({ id: m.labelId, name: m.labelName })) }),
    updateProfile: async (d) => {
      db.profile = { ...db.profile, stageName: d.stageName, bio: d.bio, socials: d.socials };
      return mockDelay(db.profile, 600);
    },
    statements: (mode, publisher = PUBLISHER_SCOPE_ALL) => {
      const scopes = mode === 'label' ? [LABEL.id] : [null, ...mockMemberships(persona()).filter((m) => m.permissions.canViewRevenue).map((m) => m.labelId)];
      const pick = publisher === PUBLISHER_SCOPE_ALL ? scopes : scopes.filter((x) => (publisher === PUBLISHER_SCOPE_INDEPENDENT ? x === null : x === publisher));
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
    comments: () => mockDelay(db.comments),
    replyComment: async (id, body) => {
      const c = db.comments.find((x) => x.id === id)!;
      c.reply = { body, createdAt: new Date().toISOString() };
      return mockDelay(c);
    },
    roster: () => mockDelay(db.roster),
    inviteArtist: async (phone, permissions) => {
      if (phone)
        db.roster.push({ artistId: `art-${Date.now()}`, name: phone, avatarUrl: null, verified: false, status: 'invited', joinedAt: null, monthlyListeners: 0, releases: 0, permissions });
      return mockDelay({ inviteUrl: `https://leybl.zornavo.com/join/${Math.random().toString(36).slice(2, 12)}` }, 600);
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
      const m: LabelTeamMember = { userId: `u${Date.now()}`, name: phone, phone, email: null, role, status: 'invited', addedAt: new Date().toISOString().slice(0, 10) };
      db.team.push(m);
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
      db.bank = { holderName: d.holderName.toUpperCase(), bankName: d.bankName, accountMasked: `•••• •••• •••• ${d.account.slice(-4)}`, updatedAt: new Date().toISOString() };
      return mockDelay(db.bank, 700);
    },
    totpSetup: async () => {
      const secret = 'JBSWY3DPEHPK3PXP' + Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[^A-Z2-7]/g, 'Q');
      db.pendingTotp = {
        secret,
        otpauthUrl: `otpauth://totp/Zornavo%20Studio:${encodeURIComponent(mockUser(persona()).displayName)}?secret=${secret}&issuer=Zornavo`,
        backupCodes: Array.from({ length: 10 }, () => `${Math.random().toString().slice(2, 6)}-${Math.random().toString().slice(2, 6)}`),
      };
      return mockDelay(db.pendingTotp, 400);
    },
    totpEnable: async (code) => {
      if (!/^\d{6}$/.test(code)) return mockError(400, 'TOTP_INVALID', 'Invalid code');
      db.totp = true;
      return mockDelay(undefined, 500);
    },
    totpDisable: async () => {
      db.totp = false;
      return mockDelay(undefined, 400);
    },
    stepUp: async (code) => mockDelay(/^\d{6}$/.test(code), 500),
  };
}

let instance: StudioApi | null = null;
export function getApi(): StudioApi {
  instance ??= publicEnv.useMocks ? mockApi() : realApi();
  return instance;
}

export function errorCode(e: unknown): string | null {
  return e instanceof ApiRequestError ? e.code : null;
}

export { MOCK_OTP };

let uploadClient: ReturnType<typeof createApiClient> | null = null;
/** Fayl yuklash uchun klient: mock rejimda null (yuklash taqlid qilinadi). */
export function getUploadClient() {
  if (publicEnv.useMocks) return null;
  uploadClient ??= createApiClient({ baseUrl: publicEnv.apiUrl });
  return uploadClient;
}
