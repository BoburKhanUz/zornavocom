/**
 * Studio API klienti: haqiqiy API (standart) yoki mock qatlam (faqat USE_MOCKS=true, dev/demo build).
 * Barcha javoblar `@zornavo/shared` sxemalari bo'yicha tiplangan. Tokenlar faqat httpOnly cookie'da
 * (`X-Auth-Transport: cookie`), klient ularni hech qachon o'qimaydi va saqlamaydi.
 */
import { draftPatchBody, forgetTrackIds, rememberTrackIds, serverTrackId } from './draft-sync';
import { z } from 'zod';
import {
  type StepUpRequest,
  contractDetailSchema,
  fanCommentSchema,
  labelArtistSchema,
  labelArtistRevenueSchema,
  type LabelArtistRevenue,
  labelInvitationSchema,
  labelTeamMemberSchema,
  releaseSummarySchema,
  revenueStatementSchema,
  studioPlatformShareSchema,
  statsOverviewSchema,
  studioContextSchema,
  totpSetupResultSchema,
  contractSignatureSchema,
  signedUrlSchema,
  recoveryCodesSchema,
  mfaRecoveryStatusSchema,
  MFA_RECOVERY_ENDPOINTS,
  type MfaRecoveryStatus,
  payoutAccountSchema,
  balanceSchema,
  payoutRequestInfoSchema,
  releaseDetailSchema,
  type ReleaseDetail,
  releaseSubmitResultSchema,
  studioCommentsPageSchema,
  studioApplicationSchema,
  userMeSchema,
  type ArtistProfile,
  type ArtistProfileUpdate,
  type BankDetails,
  type Balance,
  type PayoutRequestInfo,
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
  type StudioPlatformShare,
  type StatsOverview,
  type StatsRange,
  type StudioContextResponse,
  type TotpSetupResult,
  type StudioArtistApplication,
  type UserMe,
  type ApplicationState,
  type PublisherScope,
  artistProfileSchema,
  STUDIO_MEDIA_EXTRAS_ENDPOINTS,
  studioVideoSchema,
  studioVideoSubmitResultSchema,
  studioRingtoneSchema,
  studioRingtoneSubmitResultSchema,
  studioRingtoneSourceTrackSchema,
  type StudioVideo,
  type StudioVideoCreate,
  type StudioVideoUpdate,
  type StudioRingtone,
  type StudioRingtoneCreate,
  type StudioRingtoneUpdate,
  type StudioRingtoneSourceTrack,
} from '@zornavo/shared';
import {
  ApiRequestError,
  apiValidationText,
  createApiClient,
  publicEnv,
  todayIn,
} from '@zornavo/panel-ui';
import { MOCK_OTP, type Persona } from './mock-constants';
import { gapsRealApi, platformFreeModeOf, telegramFirstOf, type StudioGapsApi } from './api-gaps';
import type { StudioMode } from './mode';

export interface Genre {
  id: string;
  /** uz-Cyrl ixtiyoriy: eski API javoblarida bo'lmasa, uz-Latn'dan transliteratsiya qilinadi. */
  names: Record<'uz-Latn' | 'ru' | 'en', string> & { 'uz-Cyrl'?: string };
}

/** Kirish natijasi: 2FA yoqilgan akkauntda sessiya `mfaRequired` holatida ochiladi (SEC2-N01). */
export interface LoginOutcome {
  mfaRequired: boolean;
}
const loginOutcomeSchema = z.object({ mfaRequired: z.boolean().optional() }).passthrough();
const loginOutcome = (r: z.infer<typeof loginOutcomeSchema>): LoginOutcome => ({
  mfaRequired: r.mfaRequired === true,
});

/** Step-up omili: SMS kod, autentifikator kodi yoki 2FA zaxira (tiklash) kodi. */
export type StepUpFactor = 'sms' | 'totp' | 'recovery';

/**
 * POST /auth/step-up tanasi (`stepUpSchema`). Zaxira kod `totp` usulida yuboriladi — API `mfaCodeField`
 * 6 xonali TOTP'ni ham, `abcd-efgh` zaxira kodni ham qabul qiladi (login 2FA bilan bir xil mantiq).
 */
export function stepUpBody(code: string, factor: StepUpFactor): StepUpRequest {
  return factor === 'sms' ? { method: 'sms', code } : { method: 'totp', code };
}

export interface StudioApi extends StudioGapsApi {
  requestOtp(phone: string, captchaToken?: string | null): Promise<void>;
  /** `mfaRequired` — sessiya ochildi, lekin 2FA kodi kerak (`mfaVerify`). */
  verifyOtp(phone: string, code: string, persona?: Persona): Promise<LoginOutcome>;
  emailLogin(
    email: string,
    password: string,
    persona?: Persona,
    captchaToken?: string | null,
  ): Promise<LoginOutcome>;
  /** POST /auth/mfa/verify — TOTP yoki zaxira kod (kirishning ikkinchi bosqichi). */
  mfaVerify(code: string): Promise<void>;
  logout(): Promise<void>;
  me(): Promise<UserMe>;
  context(): Promise<StudioContextResponse>;
  submitArtistApplication(data: StudioArtistApplication): Promise<ApplicationState>;
  submitLabelApplication(data: LabelApplication): Promise<ApplicationState>;
  /** `publisher` — san'atkor rejimida 'all' | 'independent' | leybl id. */
  stats(
    mode: StudioMode,
    range: StatsRange,
    opts?: { artistId?: string; publisher?: PublisherScope },
  ): Promise<StatsOverview>;
  releases(mode: StudioMode): Promise<ReleaseSummary[]>;
  genres(): Promise<Genre[]>;
  /** Trek kayfiyat teglari ro'yxati (oqim). */
  moods(): Promise<Genre[]>;
  getDraft(id: string): Promise<ReleaseDraft | null>;
  saveDraft(draft: ReleaseDraft): Promise<ReleaseDraft>;
  submitRelease(input: ReleaseInput, draftId: string): Promise<ReleaseSummary>;
  profile(): Promise<ArtistProfile>;
  updateProfile(data: ArtistProfileUpdate): Promise<ArtistProfile>;
  statements(mode: StudioMode, publisher?: PublisherScope): Promise<RevenueStatement[]>;
  /** Hozirgi platforma ulushi va oldindan e'lon qilingan o'zgarishlar. */
  platformShare(mode: StudioMode): Promise<StudioPlatformShare>;
  contracts(): Promise<ContractDetail[]>;
  startContractSign(id: string): Promise<void>;
  confirmContractSign(id: string, code: string): Promise<ContractDetail>;
  /** Imzolangan PDF uchun vaqtinchalik havola; hali tayyor bo'lmasa null. */
  contractPdfUrl(versionId: string): Promise<string | null>;
  invitations(): Promise<LabelInvitation[]>;
  respondInvitation(id: string, accept: boolean): Promise<LabelInvitation>;
  comments(): Promise<FanComment[]>;
  replyComment(id: string, body: string): Promise<FanComment>;
  roster(): Promise<LabelArtist[]>;
  /** GET /studio/label/revenue/artists — leybl daromadi san'atkorlar kesimida (davr: YYYY-MM, bo'sh — barchasi). */
  labelArtistRevenue(q?: { period?: string; artistId?: string }): Promise<LabelArtistRevenue>;
  inviteArtist(
    phone: string | undefined,
    permissions: LabelArtistPermissions,
  ): Promise<{ inviteUrl: string }>;
  updateArtistPermissions(
    artistId: string,
    permissions: LabelArtistPermissions,
  ): Promise<LabelArtist>;
  removeArtist(artistId: string): Promise<void>;
  team(): Promise<LabelTeamMember[]>;
  inviteMember(phone: string, role: LabelMemberRole): Promise<LabelTeamMember>;
  updateMemberRole(userId: string, role: LabelMemberRole): Promise<LabelTeamMember>;
  removeMember(userId: string): Promise<void>;
  bankDetails(): Promise<MaskedBankDetails | null>;
  updateBankDetails(data: BankDetails): Promise<MaskedBankDetails>;
  /** GET /settings/public → `all_free_mode` (ishga tushish davri: hamma uchun bepul). */
  platformFreeMode(): Promise<boolean>;
  /** Kirish kodi avval Telegram'ga yuboriladimi (kod ekranidagi eslatma uchun). */
  telegramFirst(): Promise<boolean>;
  /** GET /studio/payout/balance — mavjud balans va minimal chiqarish summasi (settings: payout_min_amount_minor). */
  payoutBalance(): Promise<Balance>;
  /** GET /studio/payout/requests — chiqarib olish so'rovlari tarixi. */
  payoutRequests(): Promise<PayoutRequestInfo[]>;
  /** POST /studio/payout/requests (step-up: `payout.request`). */
  requestPayout(amountUzs: number): Promise<PayoutRequestInfo>;
  /** POST /auth/mfa/totp/setup (omil bor bo'lsa — step-up kerak, klient avtomatik so'raydi). */
  totpSetup(): Promise<TotpSetupResult>;
  /** POST /auth/mfa/totp/confirm → zaxira kodlar (bir marta ko'rsatiladi). */
  totpEnable(code: string): Promise<string[]>;
  /** DELETE /auth/mfa (step-up). */
  totpDisable(): Promise<void>;
  /** GET /auth/mfa/recovery-codes — qolgan zaxira kodlar soni (kodlarning o'zi qaytmaydi). */
  recoveryStatus(): Promise<MfaRecoveryStatus>;
  /** POST /auth/mfa/recovery-codes (step-up) — yangi to'plam, eskilari bekor. */
  regenerateRecoveryCodes(): Promise<string[]>;
  /** Qayta tasdiqlash uchun SMS kod yuborish (POST /auth/step-up/sms). */
  requestStepUpSms(): Promise<void>;
  /**
   * Sessiyani qayta tasdiqlash (POST /auth/step-up). Token qaytmaydi — server sessiyada belgilaydi.
   * `factor`: `sms` (2FA o'chiq akkaunt), `totp` (2FA yoqilgan — API SMS'ni rad etadi) yoki `recovery` —
   * bir martalik zaxira kod (API `totp` usulida qabul qiladi: bir marta ishlatadi, audit + xabar, login bilan bir xil limit).
   */
  stepUp(code: string, action: string, factor?: StepUpFactor): Promise<boolean>;
  // ---------- Kliplar va ringtonlar (`/studio/videos`, `/studio/ringtones`) ----------
  videos(mode: StudioMode): Promise<StudioVideo[]>;
  createVideo(input: StudioVideoCreate): Promise<StudioVideo>;
  updateVideo(id: string, patch: StudioVideoUpdate): Promise<StudioVideo>;
  submitVideo(id: string): Promise<StudioVideo>;
  /** Yuklangan klip faylini almashtirish (`uploadId` — kind=video yuklamasi). */
  replaceVideoFile(id: string, uploadId: string): Promise<StudioVideo>;
  deleteVideo(id: string): Promise<void>;
  ringtones(mode: StudioMode): Promise<StudioRingtone[]>;
  /** Rington va klipni bog'lash uchun o'z treklari (reliz nomi bilan). */
  ringtoneSourceTracks(mode: StudioMode): Promise<StudioRingtoneSourceTrack[]>;
  createRingtone(input: StudioRingtoneCreate): Promise<StudioRingtone>;
  updateRingtone(id: string, patch: StudioRingtoneUpdate): Promise<StudioRingtone>;
  submitRingtone(id: string): Promise<StudioRingtone>;
  deleteRingtone(id: string): Promise<void>;
}

// ---------- Haqiqiy API ----------
/** Joriy kabinet rejimi (host bo'yicha, RootProviders o'rnatadi): shartnoma va to'lov so'rovlarida `?mode=`. */
let currentMode: StudioMode = 'artist';
export function setApiMode(mode: StudioMode) {
  currentMode = mode;
}
const SERVER_IDS_KEY = 'zn.wizard.server';
const isUuid = (v: string | undefined | null): v is string =>
  Boolean(v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v));

/** Wizard'ning lokal qoralama id'si → serverdagi reliz (albom) id'si. */
function serverIds(): Record<string, { id: string; key: string }> {
  try {
    return JSON.parse(localStorage.getItem(SERVER_IDS_KEY) ?? '{}') as Record<
      string,
      { id: string; key: string }
    >;
  } catch {
    return {};
  }
}
function rememberServerId(localId: string, v: { id: string; key: string } | null) {
  const m = serverIds();
  if (v) m[localId] = v;
  else delete m[localId];
  localStorage.setItem(SERVER_IDS_KEY, JSON.stringify(m));
}

function realApi(): StudioApi {
  const api = createApiClient({
    baseUrl: publicEnv.apiUrl,
    onUnauthorized: () => {
      if (typeof window !== 'undefined' && !location.pathname.startsWith('/login'))
        location.href = `/login?next=${encodeURIComponent(location.pathname)}&expired=1`;
    },
  });
  const ok = z.unknown();
  const toState = (a: z.infer<typeof studioApplicationSchema>): ApplicationState => ({
    kind: a.kind,
    status: a.status,
    submittedAt: a.submittedAt,
    rejectionReason: a.rejectionReason,
  });
  const toMasked = (a: z.infer<typeof payoutAccountSchema>): MaskedBankDetails => ({
    holderName: a.holderName,
    bankName: a.bankName ?? '',
    accountMasked: a.accountMasked,
    updatedAt: a.updatedAt,
    status: a.status,
    rejectionReason: a.rejectionReason ?? null,
  });

  /** Serverdagi qoralama: tur/artist/nashriyotchi o'zgarsa — eski qoralama o'chirilib, yangisi yaratiladi. */
  async function ensureServerDraft(
    localId: string,
    d: {
      type?: string;
      title?: string;
      primaryArtistId?: string;
      publisherLabelId?: string | null;
    },
  ): Promise<string | null> {
    // Serverdan ochilgan qoralama/rad etilgan reliz: id — serverdagi reliz id'si; tur va nashriyotchi PATCH bilan o'zgaradi.
    if (isUuid(localId)) {
      if (d.type)
        await api.patch(
          `/studio/releases/${localId}`,
          { type: d.type, publisherLabelId: d.publisherLabelId ?? null },
          { schema: ok },
        );
      return localId;
    }
    if (!d.type || !d.title?.trim() || !isUuid(d.primaryArtistId)) return null;
    const key = `${d.type}|${d.primaryArtistId}|${d.publisherLabelId ?? ''}`;
    const known = serverIds()[localId];
    if (known && known.key === key) return known.id;
    if (known)
      await api.delete(`/studio/releases/${known.id}`, { schema: ok }).catch(() => undefined);
    const created = await api.post(
      '/studio/releases',
      {
        type: d.type,
        title: d.title.trim(),
        primaryArtistId: d.primaryArtistId,
        publisherLabelId: d.publisherLabelId ?? null,
      },
      { schema: releaseDetailSchema },
    );
    rememberServerId(localId, { id: created.id, key });
    return created.id;
  }

  return {
    // Captcha JSON body'da `captchaToken` sifatida (phoneOtpRequestSchema).
    requestOtp: async (phone, captchaToken) =>
      void (await api.post(
        '/auth/phone/request',
        { phone, ...(captchaToken ? { captchaToken } : {}) },
        { schema: ok },
      )),
    verifyOtp: async (phone, code) =>
      loginOutcome(
        await api.post('/auth/phone/verify', { phone, code }, { schema: loginOutcomeSchema }),
      ),
    emailLogin: async (email, password, _p, captchaToken) =>
      loginOutcome(
        await api.post(
          '/auth/email/login',
          { email, password, ...(captchaToken ? { captchaToken } : {}) },
          { schema: loginOutcomeSchema },
        ),
      ),
    mfaVerify: async (code) => void (await api.post('/auth/mfa/verify', { code }, { schema: ok })),
    logout: async () => void (await api.post('/auth/logout', {}, { schema: ok })),
    me: () => api.get('/me', { schema: userMeSchema }),
    context: () => api.get('/studio/context', { schema: studioContextSchema }),
    submitArtistApplication: async (d) =>
      toState(
        await api.post('/studio/applications/artist', d, { schema: studioApplicationSchema }),
      ),
    submitLabelApplication: async (d) =>
      toState(await api.post('/studio/applications/label', d, { schema: studioApplicationSchema })),
    stats: (mode, range, opts) =>
      api.get(`/studio/${mode}/stats`, {
        query: { range, artistId: opts?.artistId, publisher: opts?.publisher },
        schema: statsOverviewSchema,
      }),
    releases: (mode) =>
      api.get(`/studio/${mode}/releases`, { schema: z.array(releaseSummarySchema) }),
    genres: () =>
      api.get('/studio/genres', {
        schema: z.array(
          z.object({
            id: z.string(),
            names: z.object({
              'uz-Latn': z.string(),
              'uz-Cyrl': z.string().optional(),
              ru: z.string(),
              en: z.string(),
            }),
          }),
        ),
      }),
    moods: () =>
      api.get('/studio/moods', {
        schema: z.array(
          z.object({
            id: z.string(),
            names: z.object({
              'uz-Latn': z.string(),
              'uz-Cyrl': z.string().optional(),
              ru: z.string(),
              en: z.string(),
            }),
          }),
        ),
      }),
    ...gapsRealApi(api, () => currentMode),
    // Qoralama wizard'da lokal saqlanadi (fayllar bilan); serverda — reliz qoralamasi. Server id bilan — serverdagi holat.
    getDraft: async (id) => {
      if (!isUuid(id)) return null;
      const r = await api.get(`/studio/releases/${id}`, { schema: releaseDetailSchema });
      return releaseToDraft(r);
    },
    saveDraft: async (d) => {
      const id = await ensureServerDraft(d.id, {
        type: d.type,
        title: d.title,
        primaryArtistId: d.primaryArtistId,
        publisherLabelId: d.publisherLabelId,
      });
      if (!id) return d;
      // I-5: til, muqova, treklar ham serverga — "Davom ettirish" hech narsani yo'qotmaydi.
      const { tracks, ...base } = draftPatchBody(d, (l) => serverTrackId(id, l));
      if (Object.keys(base).length) await api.patch(`/studio/releases/${id}`, base, { schema: ok });
      if (tracks) {
        const r = await api.patch(
          `/studio/releases/${id}`,
          { tracks },
          { schema: releaseDetailSchema },
        );
        const named = (d.tracks ?? []).filter((t) => t?.title?.trim());
        rememberTrackIds(
          id,
          named.flatMap((t, i) =>
            t?.id && r.tracks[i] ? [[t.id, r.tracks[i].id] as [string, string]] : [],
          ),
        );
      }
      return d;
    },
    submitRelease: async (input, draftId) => {
      const id = await ensureServerDraft(draftId, input);
      if (!id) throw new ApiRequestError(400, 'VALIDATION_FAILED', 'primaryArtistId');
      const futureDate = input.releaseDate > todayIn();
      await api.patch(
        `/studio/releases/${id}`,
        {
          title: input.title,
          genreId: input.genreId,
          language: input.language,
          coverUploadId: input.coverUploadId,
          releaseDate: input.releaseDate,
          // Kelajakdagi sana — o'sha kuni 00:00 (Toshkent, UTC+5) da ochiladi; aks holda moderatsiyadan keyin darhol.
          releaseAt: futureDate ? `${input.releaseDate}T00:00:00+05:00` : null,
          copyrightLine: input.copyrightLine ?? null,
          upc: input.upc || null,
          tracks: input.tracks.map((t) => ({
            ...(serverTrackId(id, t.id) ? { id: serverTrackId(id, t.id) } : {}),
            title: t.title,
            version: t.version,
            audioUploadId: t.audioUploadId,
            durationSec: serverTrackId(id, t.id) ? undefined : t.durationSec,
            explicit: t.explicit,
            isrc: t.isrc || undefined,
            language: t.language,
            credits: t.credits.map((c) => ({
              role: c.role,
              name: c.name,
              ...(isUuid(c.artistId) ? { artistId: c.artistId } : {}),
            })),
            lyricsPlain: t.lyricsPlain,
            lyricsLrc: t.lyricsLrc,
            ...(t.moodIds ? { moodIds: t.moodIds.filter(isUuid) } : {}),
            ...(t.activities ? { activities: t.activities } : {}),
            ...(t.featuredArtists
              ? { featuredArtistIds: t.featuredArtists.map((a) => a.id).filter(isUuid) }
              : {}),
          })),
        },
        { schema: ok },
      );
      const r = await api.post(
        `/studio/releases/${id}/submit`,
        {},
        { schema: releaseSubmitResultSchema },
      );
      rememberServerId(draftId, null);
      forgetTrackIds(id);
      const d = r.release;
      return {
        id: d.id,
        title: d.title,
        type: d.type,
        status: d.status,
        coverUrl: d.cover?.url ?? null,
        artistName: d.primaryArtist.name,
        artistId: d.primaryArtist.id,
        trackCount: d.tracks.length,
        releaseDate: d.releaseDate,
        updatedAt: new Date().toISOString(),
        rejectionReason: null,
        streams: 0,
        labelId: d.publisherLabel?.id ?? null,
        labelName: d.publisherLabel?.name ?? null,
      };
    },
    profile: () => api.get('/studio/artist/profile', { schema: artistProfileSchema }),
    updateProfile: (d) => api.patch('/studio/artist/profile', d, { schema: artistProfileSchema }),
    statements: (mode, publisher) =>
      api.get(`/studio/${mode}/revenue/statements`, {
        query: { publisher },
        schema: z.array(revenueStatementSchema),
      }),
    platformShare: (mode) =>
      api.get(`/studio/${mode}/revenue/platform-share`, { schema: studioPlatformShareSchema }),
    contracts: () =>
      api.get('/studio/contracts', {
        query: { mode: currentMode },
        schema: z.array(contractDetailSchema),
      }),
    startContractSign: async (id) =>
      void (await api.post(
        `/studio/contracts/${encodeURIComponent(id)}/sign`,
        { agree: true },
        { query: { mode: currentMode }, schema: ok },
      )),
    confirmContractSign: (id, code) =>
      api.post(
        `/studio/contracts/${encodeURIComponent(id)}/confirm`,
        { code },
        { query: { mode: currentMode }, schema: contractDetailSchema },
      ),
    contractPdfUrl: async (versionId) => {
      const sigs = await api.get('/studio/contracts/signatures', {
        query: { mode: currentMode },
        schema: z.array(contractSignatureSchema),
      });
      const sig = sigs.find((x) => x.versionId === versionId && x.pdfReady);
      if (!sig) return null;
      return (
        await api.get(`/studio/contracts/signatures/${sig.id}/pdf`, {
          query: { mode: currentMode },
          schema: signedUrlSchema,
        })
      ).url;
    },
    invitations: () =>
      api.get('/studio/artist/invitations', { schema: z.array(labelInvitationSchema) }),
    respondInvitation: (id, accept) =>
      api.post(
        `/studio/artist/invitations/${encodeURIComponent(id)}/${accept ? 'accept' : 'decline'}`,
        {},
        { schema: labelInvitationSchema },
      ),
    comments: async () =>
      (await api.get('/studio/artist/comments', { schema: studioCommentsPageSchema })).items,
    replyComment: (id, body) =>
      api.post(
        `/studio/artist/comments/${encodeURIComponent(id)}/reply`,
        { body },
        { schema: fanCommentSchema },
      ),
    roster: () => api.get('/studio/label/artists', { schema: z.array(labelArtistSchema) }),
    labelArtistRevenue: (q = {}) =>
      api.get('/studio/label/revenue/artists', {
        query: { period: q.period, artistId: q.artistId },
        schema: labelArtistRevenueSchema,
      }),
    inviteArtist: (phone, permissions) =>
      api.post(
        '/studio/label/artists/invite',
        { phone, permissions },
        { schema: z.object({ inviteUrl: z.string() }) },
      ),
    updateArtistPermissions: (id, permissions) =>
      api.patch(
        `/studio/label/artists/${encodeURIComponent(id)}`,
        { permissions },
        { schema: labelArtistSchema },
      ),
    removeArtist: async (id) =>
      void (await api.delete(`/studio/label/artists/${encodeURIComponent(id)}`, { schema: ok })),
    team: () => api.get('/studio/label/team', { schema: z.array(labelTeamMemberSchema) }),
    inviteMember: (phone, role) =>
      api.post('/studio/label/team', { phone, role }, { schema: labelTeamMemberSchema }),
    updateMemberRole: (id, role) =>
      api.patch(
        `/studio/label/team/${encodeURIComponent(id)}`,
        { role },
        { schema: labelTeamMemberSchema },
      ),
    removeMember: async (id) =>
      void (await api.delete(`/studio/label/team/${encodeURIComponent(id)}`, { schema: ok })),
    bankDetails: async () => {
      const a = await api.get('/studio/payout/bank', {
        query: { mode: currentMode },
        schema: payoutAccountSchema.nullable(),
      });
      return a ? toMasked(a) : null;
    },
    updateBankDetails: async (d) =>
      toMasked(
        await api.put('/studio/payout/bank', d, {
          query: { mode: currentMode },
          schema: payoutAccountSchema,
        }),
      ),
    telegramFirst: async () => telegramFirstOf(await api.get('/settings/public').catch(() => null)),
    platformFreeMode: async () =>
      platformFreeModeOf(await api.get('/settings/public').catch(() => null)),
    payoutBalance: () =>
      api.get('/studio/payout/balance', { query: { mode: currentMode }, schema: balanceSchema }),
    payoutRequests: () =>
      api.get('/studio/payout/requests', {
        query: { mode: currentMode },
        schema: z.array(payoutRequestInfoSchema),
      }),
    requestPayout: (amountUzs) =>
      api.post(
        '/studio/payout/requests',
        { amountUzs },
        { query: { mode: currentMode }, schema: payoutRequestInfoSchema },
      ),
    totpSetup: () => api.post('/auth/mfa/totp/setup', {}, { schema: totpSetupResultSchema }),
    totpEnable: async (code) =>
      (
        await api.post(
          '/auth/mfa/totp/confirm',
          { code },
          { schema: recoveryCodesSchema.passthrough() },
        )
      ).recoveryCodes,
    totpDisable: async () => void (await api.delete('/auth/mfa', { schema: ok })),
    recoveryStatus: () =>
      api.get(MFA_RECOVERY_ENDPOINTS.status, { schema: mfaRecoveryStatusSchema }),
    regenerateRecoveryCodes: async () =>
      (
        await api.post(
          MFA_RECOVERY_ENDPOINTS.regenerate,
          {},
          { schema: recoveryCodesSchema.passthrough() },
        )
      ).recoveryCodes,
    requestStepUpSms: async () => void (await api.post('/auth/step-up/sms', {}, { schema: ok })),
    stepUp: async (code, _action, factor = 'sms') => {
      try {
        await api.post('/auth/step-up', stepUpBody(code, factor), { schema: ok });
        return true;
      } catch {
        return false;
      }
    },
    videos: (mode) =>
      api.get('/studio/videos', { query: { mode }, schema: z.array(studioVideoSchema) }),
    createVideo: (input) => api.post('/studio/videos', input, { schema: studioVideoSchema }),
    updateVideo: (id, patch) =>
      api.patch(`/studio/videos/${encodeURIComponent(id)}`, patch, { schema: studioVideoSchema }),
    submitVideo: async (id) =>
      (
        await api.post(
          `/studio/videos/${encodeURIComponent(id)}/submit`,
          {},
          { schema: studioVideoSubmitResultSchema },
        )
      ).video,
    replaceVideoFile: (id, uploadId) =>
      api.post(
        STUDIO_MEDIA_EXTRAS_ENDPOINTS.videoFile(id),
        { uploadId },
        { schema: studioVideoSchema },
      ),
    deleteVideo: async (id) =>
      void (await api.delete(`/studio/videos/${encodeURIComponent(id)}`, { schema: ok })),
    ringtones: (mode) =>
      api.get('/studio/ringtones', { query: { mode }, schema: z.array(studioRingtoneSchema) }),
    ringtoneSourceTracks: (mode) =>
      api.get('/studio/ringtones/source-tracks', {
        query: { mode },
        schema: z.array(studioRingtoneSourceTrackSchema),
      }),
    createRingtone: (input) =>
      api.post('/studio/ringtones', input, { schema: studioRingtoneSchema }),
    updateRingtone: (id, patch) =>
      api.patch(`/studio/ringtones/${encodeURIComponent(id)}`, patch, {
        schema: studioRingtoneSchema,
      }),
    submitRingtone: async (id) =>
      (
        await api.post(
          `/studio/ringtones/${encodeURIComponent(id)}/submit`,
          {},
          { schema: studioRingtoneSubmitResultSchema },
        )
      ).ringtone,
    deleteRingtone: async (id) =>
      void (await api.delete(`/studio/ringtones/${encodeURIComponent(id)}`, { schema: ok })),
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

/** API xato kodini foydalanuvchi matniga aylantirish (`apiErrors.*` i18n kalitlari; noma'lum — umumiy xato). */
export function errorMessage(t: (k: never) => string, e: unknown): string {
  const code = errorCode(e);
  const tt = t as unknown as (k: string) => string;
  // VALIDATION_ERROR: shared sxemaning xato kodi (masalan ACCOUNT_NUMBER_INVALID) — aniq matn.
  const validation = apiValidationText(t, e);
  if (validation) return validation;
  if (code) {
    const key = `apiErrors.${code}`;
    const msg = tt(key);
    if (msg && msg !== key) return msg;
  }
  return tt('common.error');
}

/** Serverdagi reliz → wizard qoralamasi (ReleaseDraft). */
export function releaseToDraft(r: ReleaseDetail): ReleaseDraft {
  return {
    id: r.id,
    updatedAt: r.updatedAt,
    type: r.type,
    title: r.title,
    primaryArtistId: r.primaryArtist.id,
    publisherLabelId: r.publisherLabel?.id ?? null,
    genreId: r.genreId ?? undefined,
    language: (r.language ?? undefined) as ReleaseDraft['language'],
    coverUploadId: r.cover?.uploadId,
    releaseDate: r.releaseDate ?? undefined,
    copyrightLine: r.copyrightLine ?? undefined,
    upc: r.upc ?? undefined,
    tracks: r.tracks.map((t) => ({
      title: t.title,
      version: t.version ?? undefined,
      audioUploadId: t.audio?.uploadId,
      durationSec: t.durationMs ? Math.round(t.durationMs / 1000) : undefined,
      explicit: t.explicit,
      isrc: t.isrc ?? undefined,
      language: (t.language ?? undefined) as NonNullable<
        ReleaseDraft['tracks']
      >[number]['language'],
      credits: t.credits.map((c) => ({
        role: c.role,
        name: c.name,
        ...(c.artistId ? { artistId: c.artistId } : {}),
      })),
      moodIds: t.moodIds,
      activities: t.activities,
      featuredArtists: t.featuredArtists,
    })),
  };
}
