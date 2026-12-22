/**
 * Studio API klienti: haqiqiy API (standart) yoki mock qatlam (faqat USE_MOCKS=true, dev/demo build).
 * Barcha javoblar `@zornavo/shared` sxemalari bo'yicha tiplangan. Tokenlar faqat httpOnly cookie'da
 * (`X-Auth-Transport: cookie`), klient ularni hech qachon o'qimaydi va saqlamaydi.
 */
import { z } from 'zod';
import {
  applicationStateSchema,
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
  artistProfileSchema,
} from '@zornavo/shared';
import { ApiRequestError, createApiClient, publicEnv } from '@zornavo/panel-ui';
import { MOCK_OTP, type Persona } from './mock-constants';
import type { StudioMode } from './mode';

export interface Genre {
  id: string;
  names: Record<'uz-Latn' | 'ru' | 'en', string>;
}

export interface StudioApi {
  requestOtp(phone: string, captchaToken?: string | null): Promise<void>;
  verifyOtp(phone: string, code: string, persona?: Persona): Promise<void>;
  emailLogin(email: string, password: string, persona?: Persona, captchaToken?: string | null): Promise<void>;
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
  /** Qayta tasdiqlash uchun SMS kod yuborish (POST /auth/step-up/sms). */
  requestStepUpSms(): Promise<void>;
  /** Sessiyani qayta tasdiqlash (POST /auth/step-up). Token qaytmaydi — server sessiyada belgilaydi. */
  stepUp(code: string, action: string): Promise<boolean>;
}

// ---------- Haqiqiy API ----------
function realApi(): StudioApi {
  const api = createApiClient({
    baseUrl: publicEnv.apiUrl,
    onUnauthorized: () => {
      if (typeof window !== 'undefined' && !location.pathname.startsWith('/login')) location.href = `/login?next=${encodeURIComponent(location.pathname)}&expired=1`;
    },
  });
  const ok = z.unknown();
  return {
    // Captcha JSON body'da `captchaToken` sifatida (phoneOtpRequestSchema).
    requestOtp: async (phone, captchaToken) => void (await api.post('/auth/phone/request', { phone, ...(captchaToken ? { captchaToken } : {}) }, { schema: ok })),
    verifyOtp: async (phone, code) => void (await api.post('/auth/phone/verify', { phone, code }, { schema: ok })),
    emailLogin: async (email, password, _p, captchaToken) => void (await api.post('/auth/email/login', { email, password, ...(captchaToken ? { captchaToken } : {}) }, { schema: ok })),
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
    updateBankDetails: (d) => api.put('/studio/payout/bank', d, { schema: maskedBankDetailsSchema }),
    totpSetup: () => api.post('/me/2fa/setup', {}, { schema: totpSetupResponseSchema }),
    totpEnable: async (code) => void (await api.post('/me/2fa/enable', { code }, { schema: ok })),
    totpDisable: async (code) => void (await api.post('/me/2fa/disable', { code }, { schema: ok })),
    requestStepUpSms: async () => void (await api.post('/auth/step-up/sms', {}, { schema: ok })),
    stepUp: async (code) => {
      try {
        await api.post('/auth/step-up', { method: 'sms', code }, { schema: z.object({ reauthenticatedAt: z.string() }) });
        return true;
      } catch {
        return false;
      }
    },
  };
}

let instance: StudioApi | null = null;
export function getApi(): StudioApi {
  if (!instance) {
    // `process.env.ZORNAVO_MOCKS_COMPILED` build vaqtida "true"/"false" bilan almashtiriladi (next.config.ts):
    // production build'da shart doim false bo'ladi va mock modul bundle'ga kirmaydi.
    if (process.env.ZORNAVO_MOCKS_COMPILED === 'true' && publicEnv.useMocks) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      instance = (require('./mock-api') as typeof import('./mock-api')).mockApi();
    } else {
      instance = realApi();
    }
  }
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
