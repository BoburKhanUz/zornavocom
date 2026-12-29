/**
 * Studio API: relizni boshqarish (batafsil, matn, bo'linish, hududlar, revision, takedown, statistika),
 * takliflar (token bilan qabul, xodim takliflari, yuborilgan takliflar), leybl profili, leybldan chiqish,
 * ariza/da'vo va to'lov so'rovlari. Haqiqiy API — `gapsRealApi`, mock — `mock-api-gaps.ts`.
 */
import { z } from 'zod';
import {
  albumRevisionCreateSchema,
  artistClaimCreateSchema,
  artistClaimSchema,
  balanceSchema,
  claimableArtistSchema,
  commentModerationSchema,
  itemStatsSchema,
  labelProfileSchema,
  labelProfileUpdateSchema,
  myInvitationSchema,
  payoutRequestInfoSchema,
  releaseDetailSchema,
  revisionSchema,
  searchResultSchema,
  sentInvitationSchema,
  studioApplicationSchema,
  studioFanCommentSchema,
  studioTakedownRequestSchema,
  takedownResultSchema,
  trackRevisionCreateSchema,
  type ArtistClaim,
  type ArtistSummary,
  type AvailabilityUpdate,
  type Balance,
  type ClaimableArtist,
  type ItemStats,
  type LabelProfile,
  type LyricsUpdate,
  type MyInvitation,
  type PayoutRequestInfo,
  type ReleaseDetail,
  type Revision,
  type RightsSplitsUpdate,
  type StatsRange,
  type StudioApplication,
  type StudioArtistApplication,
  type StudioFanComment,
  type StudioLabelApplication,
} from '@zornavo/shared';
import type { createApiClient } from '@zornavo/panel-ui';

export type SentInvitation = z.infer<typeof sentInvitationSchema>;
export type LabelProfileUpdate = z.infer<typeof labelProfileUpdateSchema>;
export type AlbumRevisionInput = z.infer<typeof albumRevisionCreateSchema>;
export type TrackRevisionInput = z.infer<typeof trackRevisionCreateSchema>;
export type TakedownInput = z.infer<typeof studioTakedownRequestSchema>;
export type ArtistClaimInput = z.infer<typeof artistClaimCreateSchema>;
export type CommentAction = z.infer<typeof commentModerationSchema>['action'];

export interface StudioGapsApi {
  /** GET /studio/releases/:id — reliz to'liq (treklar, matn, bo'linish, hududlar, rad etish sababi). */
  getRelease(id: string): Promise<ReleaseDetail>;
  saveLyrics(releaseId: string, trackId: string, body: LyricsUpdate): Promise<ReleaseDetail>;
  saveSplits(
    releaseId: string,
    trackId: string,
    splits: RightsSplitsUpdate['splits'],
  ): Promise<ReleaseDetail>;
  /** null — butun dunyo (cheklovni olib tashlash). */
  setAvailability(releaseId: string, body: AvailabilityUpdate | null): Promise<ReleaseDetail>;
  revisions(releaseId: string): Promise<Revision[]>;
  createAlbumRevision(releaseId: string, body: AlbumRevisionInput): Promise<Revision>;
  createTrackRevision(trackId: string, body: TrackRevisionInput): Promise<Revision>;
  requestTakedown(releaseId: string, body: TakedownInput): Promise<void>;
  releaseStats(releaseId: string, range: StatsRange): Promise<ItemStats>;
  trackStats(trackId: string, range: StatsRange): Promise<ItemStats>;

  /** Menga kelgan barcha takliflar (artist va xodim). */
  myInvitations(): Promise<MyInvitation[]>;
  acceptInvitation(id: string, artistId?: string): Promise<MyInvitation>;
  declineInvitation(id: string): Promise<MyInvitation>;
  /** SMS/email havolasidagi token bilan qabul qilish. */
  acceptInvitationToken(token: string, artistId?: string): Promise<MyInvitation>;
  /** I-11: havola-taklifni qabul qilishdan oldin ko'rish (leybl nomi, tur, rol/huquqlar). */
  previewInvitationToken(token: string): Promise<MyInvitation>;
  /** Leybl yuborgan takliflar (artist va xodim). */
  sentInvitations(): Promise<SentInvitation[]>;
  revokeInvitation(id: string): Promise<void>;
  labelProfile(): Promise<LabelProfile>;
  updateLabelProfile(body: LabelProfileUpdate): Promise<LabelProfile>;
  /** San'atkor leybldan chiqadi (kabinet va mustaqil relizlar saqlanadi). */
  leaveLabel(labelId: string): Promise<void>;

  applications(): Promise<StudioApplication[]>;
  resubmitApplication(
    id: string,
    body: StudioArtistApplication | StudioLabelApplication,
  ): Promise<StudioApplication>;
  claimableArtists(q: string): Promise<ClaimableArtist[]>;
  /** Platformadagi sanʼatkorlar (ishtirokchi tanlash) — ommaviy qidiruv, faqat ommaviy maʼlumot. */
  searchArtists(q: string): Promise<ArtistSummary[]>;
  claims(): Promise<ArtistClaim[]>;
  createClaim(body: ArtistClaimInput): Promise<ArtistClaim>;

  payoutBalance(): Promise<Balance>;
  payoutRequests(): Promise<PayoutRequestInfo[]>;
  requestPayout(amountUzs: number): Promise<PayoutRequestInfo>;

  moderateComment(id: string, action: CommentAction): Promise<StudioFanComment>;
}

type Client = ReturnType<typeof createApiClient>;
const enc = encodeURIComponent;

export function gapsRealApi(api: Client, mode: () => 'artist' | 'label'): StudioGapsApi {
  const ok = z.unknown();
  const detail = { schema: releaseDetailSchema };
  return {
    getRelease: (id) => api.get(`/studio/releases/${enc(id)}`, detail),
    saveLyrics: (rid, tid, body) =>
      api.put(`/studio/releases/${enc(rid)}/tracks/${enc(tid)}/lyrics`, body, detail),
    saveSplits: (rid, tid, splits) =>
      api.put(`/studio/releases/${enc(rid)}/tracks/${enc(tid)}/splits`, { splits }, detail),
    setAvailability: (rid, body) =>
      body
        ? api.put(`/studio/releases/${enc(rid)}/availability`, body, detail)
        : api.delete(`/studio/releases/${enc(rid)}/availability`, detail),
    revisions: (rid) =>
      api.get(`/studio/releases/${enc(rid)}/revisions`, { schema: z.array(revisionSchema) }),
    createAlbumRevision: (rid, body) =>
      api.post(`/studio/releases/${enc(rid)}/revisions`, body, { schema: revisionSchema }),
    createTrackRevision: (tid, body) =>
      api.post(`/studio/tracks/${enc(tid)}/revisions`, body, { schema: revisionSchema }),
    requestTakedown: async (rid, body) =>
      void (await api.post(`/studio/releases/${enc(rid)}/takedown`, body, {
        schema: takedownResultSchema,
      })),
    releaseStats: (rid, range) =>
      api.get(`/studio/releases/${enc(rid)}/stats`, { query: { range }, schema: itemStatsSchema }),
    trackStats: (tid, range) =>
      api.get(`/studio/tracks/${enc(tid)}/stats`, { query: { range }, schema: itemStatsSchema }),

    myInvitations: () => api.get('/studio/invitations', { schema: z.array(myInvitationSchema) }),
    acceptInvitation: (id, artistId) =>
      api.post(`/studio/invitations/${enc(id)}/accept`, artistId ? { artistId } : {}, {
        schema: myInvitationSchema,
      }),
    declineInvitation: (id) =>
      api.post(`/studio/invitations/${enc(id)}/decline`, {}, { schema: myInvitationSchema }),
    previewInvitationToken: (token) =>
      api.post('/studio/invitations/preview-token', { token }, { schema: myInvitationSchema }),
    acceptInvitationToken: (token, artistId) =>
      api.post(
        '/studio/invitations/accept-token',
        { token, ...(artistId ? { artistId } : {}) },
        { schema: myInvitationSchema },
      ),
    sentInvitations: () =>
      api.get('/studio/label/invitations', { schema: z.array(sentInvitationSchema) }),
    revokeInvitation: async (id) =>
      void (await api.delete(`/studio/label/invitations/${enc(id)}`, { schema: ok })),
    labelProfile: () => api.get('/studio/label', { schema: labelProfileSchema }),
    updateLabelProfile: (body) => api.patch('/studio/label', body, { schema: labelProfileSchema }),
    leaveLabel: async (labelId) =>
      void (await api.delete(`/studio/artist/labels/${enc(labelId)}`, { schema: ok })),

    applications: () =>
      api.get('/studio/applications', { schema: z.array(studioApplicationSchema) }),
    resubmitApplication: (id, body) =>
      api.put(`/studio/applications/${enc(id)}`, body, { schema: studioApplicationSchema }),
    claimableArtists: (q) =>
      api.get('/studio/claimable-artists', {
        query: { q: q.trim() || undefined },
        schema: z.array(claimableArtistSchema),
      }),
    searchArtists: async (q) =>
      (
        await api.get('/search', {
          query: { q: q.trim(), type: 'artist', limit: 10 },
          schema: searchResultSchema.pick({ artists: true }),
        })
      ).artists,
    claims: () => api.get('/studio/claims', { schema: z.array(artistClaimSchema) }),
    createClaim: (body) => api.post('/studio/claims', body, { schema: artistClaimSchema }),

    payoutBalance: () =>
      api.get('/studio/payout/balance', { query: { mode: mode() }, schema: balanceSchema }),
    payoutRequests: () =>
      api.get('/studio/payout/requests', {
        query: { mode: mode() },
        schema: z.array(payoutRequestInfoSchema),
      }),
    requestPayout: (amountUzs) =>
      api.post(
        '/studio/payout/requests',
        { amountUzs },
        { query: { mode: mode() }, schema: payoutRequestInfoSchema },
      ),

    moderateComment: (id, action) =>
      api.post(
        `/studio/artist/comments/${enc(id)}/moderate`,
        { action },
        { schema: studioFanCommentSchema },
      ),
  };
}

/** Taklif havolasidagi token (`/invitations?token=`): faqat base64url belgilar, 20–200 uzunlik. */
export function parseInviteToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const t = raw.trim();
  return /^[A-Za-z0-9_-]{20,200}$/.test(t) ? t : null;
}

/** Bo'linish ulushlari (foizda, UI) → bazis punkt (10000 = 100%). Yig'indi aniq 10000 bo'lishi uchun oxirgisi tuzatiladi. */
export function percentToBps(percents: number[]): number[] {
  const bps = percents.map((p) => Math.round(p * 100));
  const diff = 10000 - bps.reduce((a, b) => a + b, 0);
  if (bps.length && Math.abs(diff) <= bps.length) bps[bps.length - 1] += diff;
  return bps;
}

/** To'lov so'rovi tugmasi qoidalari: balans ≥ minimal summa va rekvizit tasdiqlangan. */
export type PayoutBlock =
  'noPermission' | 'noAccount' | 'accountPending' | 'accountRejected' | 'belowMinimum' | null;
/**
 * `GET /settings/public` javobidan "hamma uchun bepul" rejimi. Daromad sahifasidagi "Platforma hozircha bepul"
 * xabari faqat shu rejim yoqilganda ko'rsatiladi (avval doim ko'rinib, 0 bo'lmagan balans bilan zid edi).
 * Javob o'qilmasa — xabar ko'rsatilmaydi.
 */
export function platformFreeModeOf(settings: unknown): boolean {
  return Boolean(
    settings &&
    typeof settings === 'object' &&
    (settings as { all_free_mode?: unknown }).all_free_mode === true,
  );
}

/** Kirish kodi avval Telegram botga boradimi (`telegram_bot` sozlangan va `otp_telegram_first` yoqilgan). */
export function telegramFirstOf(settings: unknown): boolean {
  const s = (settings ?? {}) as { telegram_bot?: unknown; otp_telegram_first?: unknown };
  return Boolean(s.telegram_bot) && s.otp_telegram_first === true;
}

export function payoutBlock(opts: {
  canRequest: boolean;
  balance: Balance | undefined;
  accountStatus: string | null | undefined;
}): PayoutBlock {
  if (!opts.canRequest) return 'noPermission';
  if (!opts.accountStatus || opts.accountStatus === 'disabled') return 'noAccount';
  if (opts.accountStatus === 'pending_verification') return 'accountPending';
  if (opts.accountStatus === 'rejected') return 'accountRejected';
  if (!opts.balance || opts.balance.availableUzs < opts.balance.minPayoutUzs) return 'belowMinimum';
  return null;
}

/** Reliz holati bo'yicha mumkin bo'lgan amallar (UI; haqiqiy tekshiruv API'da). */
export function releaseActions(
  r: Pick<ReleaseDetail, 'status' | 'editable' | 'pendingRevision' | 'takedownRequested'>,
  canEdit: boolean,
) {
  const live = r.status === 'published' || r.status === 'scheduled';
  return {
    edit: canEdit && r.editable,
    resubmit: canEdit && r.editable && r.status === 'rejected',
    revise: canEdit && live && !r.pendingRevision,
    takedown: canEdit && live && !r.takedownRequested,
    territories: canEdit && r.status !== 'in_review' && r.status !== 'taken_down',
    lyrics: canEdit && r.status !== 'in_review' && r.status !== 'taken_down',
    splits: canEdit && r.status !== 'taken_down',
  };
}

/**
 * I-11: havola-taklif kartasi matni. Leybl nomi sarlavhada; foydalanuvchi standart ismi ("Tinglovchi") bilan
 * murojaat qilinmaydi. Xodim taklifi — rol bilan, artist taklifi — profilni ulash.
 */
export function tokenInviteText(inv: Pick<MyInvitation, 'type' | 'role'> | undefined): {
  key: 'invitationsX.tokenBody' | 'invitationsX.tokenBodyMember' | 'invitationsX.tokenBodyArtist';
  role?: NonNullable<MyInvitation['role']>;
} {
  if (!inv) return { key: 'invitationsX.tokenBody' };
  if (inv.type === 'member' && inv.role)
    return { key: 'invitationsX.tokenBodyMember', role: inv.role };
  if (inv.type === 'artist') return { key: 'invitationsX.tokenBodyArtist' };
  return { key: 'invitationsX.tokenBody' };
}
