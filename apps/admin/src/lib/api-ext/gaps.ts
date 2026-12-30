/**
 * Admin bo'shliqlari (W26) uchun API qatlami: xodim 2FA enrolment tokeni, ariza hujjatlari, video/ringtonlar,
 * reklama beruvchilar va kreativ fayllari, leybl↔artist bog'lanishlari, qarshi imzo, royalti hold/kirim/hisobot,
 * moderatsiya tarixi va qulf, katalog birlashtirish va import holati, qo'llab-quvvatlash ilovalari, tizim amallari.
 *
 * Real rejim: `adminHttp()` (cookie sessiya, CSRF, STEP_UP_REQUIRED → avtomatik qayta tasdiqlash).
 * Mock rejim (`isMockMode()`): xotiradagi namuna ma'lumotlar — sahifalarni API'siz ko'rish/skrinshot uchun.
 * Maxfiy ma'lumotlar (shifrlangan ariza maydonlari, imzolangan havolalar) hech qayerda keshlanmaydi:
 * React Query'da `gcTime: 0` bilan o'qiladi va hech qachon localStorage'ga yozilmaydi.
 */
import type {
  AdvertiserView,
  MediaProcessingState,
  PartnerApplicationPayload,
  PayoutBatchView,
  PlatformShareCurrent,
  PlatformShareSet,
  PlatformShareView,
  RoyaltyHoldView,
  RoyaltyRevenueInputView,
  RoyaltyStatementDetail,
  UploadTicket,
  VideoReplacement,
} from '@zornavo/shared';
import { adminHttp, isMockMode } from '../api';
import type { ApprovalAck } from './ops';
import { mockGaps } from './mock-gaps';

export interface EnrolmentToken {
  token: string;
  expiresAt: string;
}
export interface SignedUrl {
  url: string;
  expiresAt: string;
  /** I-7: `inline` — brauzer ko'rsatadi (PDF/rasm); `attachment` — yuklab olinadi. */
  disposition?: 'inline' | 'attachment';
}
export interface ApplicationFile {
  id: string;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
}
export interface ApplicationDetails {
  id: string;
  kind: 'artist' | 'label';
  payload: PartnerApplicationPayload;
  documents: string[];
  files?: ApplicationFile[];
}
export type ApplicationDecision = 'approve' | 'reject' | 'needs_changes';
export interface AdminVideo {
  id: string;
  title: string;
  type: string;
  source: 'youtube' | 'upload' | string;
  youtubeVideoId: string | null;
  status: string;
  explicit: boolean;
  viewCount: number;
  createdAt: string;
  /** Yuklangan fayl holati (eski API javobida bo'lmasligi mumkin). */
  processing?: MediaProcessingState;
  processingError?: string | null;
  publishPending?: boolean;
  replacement?: VideoReplacement | null;
  trackId: string | null;
  artist: string;
  artistId: string | null;
  trackTitle: string | null;
  thumbnailUrl: string | null;
}
/** Ro'yxatdagi tugma: e'lon qilingan/navbatdagi — yashirish, qoralama/yashirilgan — nashr; moderatsiyadagisi — yo'q. */
export const videoStatusAction = (status: string): 'hide' | 'publish' | null =>
  status === 'published' || status === 'scheduled'
    ? 'hide'
    : status === 'draft' || status === 'taken_down'
      ? 'publish'
      : null;
export interface VideoPatch {
  title?: string;
  type?: string;
  artistId?: string;
  trackId?: string | null;
  explicit?: boolean;
  youtubeUrl?: string;
  thumbnailAssetId?: string | null;
  status?: string;
}
export type RingtonePatch = Partial<
  Pick<AdminRingtone, 'title' | 'status' | 'startMs' | 'durationMs'>
>;
export interface VideoCreate {
  title: string;
  type: string;
  artistId: string;
  trackId?: string;
  explicit: boolean;
  youtubeUrl?: string;
  originalAssetId?: string;
  thumbnailAssetId?: string;
  publish: boolean;
}
export interface AdminRingtone {
  id: string;
  title: string;
  status: string;
  startMs: number;
  durationMs: number;
  downloadCount: number;
  trackId: string | null;
  artist: string;
  trackTitle: string | null;
  trackDurationMs: number | null;
}
export interface RingtoneCreate {
  title: string;
  trackId: string;
  startMs: number;
  durationMs: number;
  publish: boolean;
}
export interface LabelArtistLink {
  id: string;
  labelId: string;
  label: string;
  artistId: string;
  artist: string;
  status: 'active' | 'ended' | string;
  canUpload: boolean;
  canEditProfile: boolean;
  canViewRevenue: boolean;
  startedAt: string;
  endedAt: string | null;
  endedReason: string | null;
}
export interface LabelArtistCreate {
  labelId: string;
  artistId: string;
  canUpload: boolean;
  canEditProfile: boolean;
  canViewRevenue: boolean;
}
export interface PickOption {
  id: string;
  name: string;
  hint?: string;
}
export interface ModerationHistoryEntry {
  id: string;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  reason: string | null;
  note: string | null;
  moderator: string | null;
  at: string;
}
export interface RevenueInputCreate {
  source: 'subscriptions' | 'ads' | 'other' | 'adjustment';
  description: string;
  grossMinor: string;
  feesMinor: string;
  taxesMinor: string;
}
export interface HoldCreate {
  trackId: string;
  validFrom: string;
  validTo?: string | null;
  reason: string;
}
export interface SearchStatus {
  enabled: boolean;
  healthy: boolean;
  prefix: string;
}
export interface QueueCounters {
  name: string;
  waiting: number;
  active: number;
  failed: number;
  delayed?: number;
  completed?: number;
}
export type AdvertiserInput = Pick<AdvertiserView, 'name' | 'status'> &
  Partial<Pick<AdvertiserView, 'legalName' | 'taxId' | 'contactEmail' | 'contactPhone'>>;
export type MergeEntity = 'artist' | 'album' | 'track';
export type UploadUsage = 'banner' | 'video' | 'cover' | 'ringtone';

/** Brauzer o'zi qo'yadigan (taqiqlangan) sarlavhalar — XHR'da o'rnatilmaydi. */
const FORBIDDEN_HEADERS = new Set(['content-length', 'host', 'connection']);

function putFile(
  ticket: UploadTicket,
  file: File,
  onProgress?: (f: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(ticket.method, ticket.uploadUrl);
    for (const [k, v] of Object.entries(ticket.headers))
      if (!FORBIDDEN_HEADERS.has(k.toLowerCase())) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`upload ${xhr.status}`));
    xhr.onerror = () => reject(new Error('network'));
    xhr.send(file);
  });
}

const enc = encodeURIComponent;

const real = () => {
  const c = adminHttp();
  /** Imzolangan PUT → storage, so'ng `POST /media/uploads/:id/complete` (hajm tekshiruvi). Qaytadi: asset ID. */
  const upload = async (
    ticket: () => Promise<UploadTicket>,
    file: File,
    onProgress?: (f: number) => void,
  ): Promise<string> => {
    const tk = await ticket();
    await putFile(tk, file, onProgress);
    await c.post(`/media/uploads/${enc(tk.assetId)}/complete`, {});
    return tk.assetId;
  };
  const meta = (file: File) => ({
    filename: file.name.slice(0, 255),
    contentType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
  });
  return {
    // ---- xodim 2FA
    issueEnrolmentToken: (userId: string) =>
      c.post<EnrolmentToken>(`/admin/users/${enc(userId)}/mfa-enrolment-token`, {}),
    requestStaffMfaReset: (userId: string, reason: string) =>
      c.post<ApprovalAck>(`/admin/users/${enc(userId)}/staff-mfa-reset`, { reason }),
    // ---- arizalar
    decryptApplication: (id: string) =>
      c.post<ApplicationDetails>(`/admin/partners/applications/${enc(id)}/decrypt`, {}),
    applicationDocumentUrl: (id: string, assetId: string) =>
      c.get<SignedUrl>(`/admin/partners/applications/${enc(id)}/documents/${enc(assetId)}`),
    decideApplication: (id: string, decision: ApplicationDecision, note?: string) =>
      c.post(`/admin/partners/applications/${enc(id)}/decision`, {
        decision,
        ...(note ? { note } : {}),
      }),
    // ---- video / ringtonlar
    videos: (q?: string) =>
      c.get<AdminVideo[]>('/admin/catalog/videos', { query: { q, limit: 100 } }),
    videoPreview: (id: string) => c.get<SignedUrl>(`/admin/catalog/videos/${enc(id)}/preview`),
    createVideo: (b: VideoCreate) => c.post<AdminVideo>('/admin/catalog/videos', b),
    patchVideo: (id: string, b: VideoPatch) =>
      c.patch<{ status?: string }>(`/admin/catalog/videos/${enc(id)}`, b),
    replaceVideoFile: (id: string, originalAssetId: string) =>
      c.post<{ id: string; switched: boolean }>(`/admin/catalog/videos/${enc(id)}/file`, {
        originalAssetId,
      }),
    ringtones: (q?: string) =>
      c.get<AdminRingtone[]>('/admin/catalog/ringtones', { query: { q, limit: 100 } }),
    createRingtone: (b: RingtoneCreate) => c.post<AdminRingtone>('/admin/catalog/ringtones', b),
    patchRingtone: (id: string, b: RingtonePatch) =>
      c.patch(`/admin/catalog/ringtones/${enc(id)}`, b),
    searchArtists: async (q: string): Promise<PickOption[]> =>
      (
        await c.get<Array<{ id: string; name: string }>>('/admin/catalog/artists', {
          query: { q, limit: 20 },
        })
      ).map((a) => ({ id: a.id, name: a.name })),
    searchTracks: async (q: string): Promise<PickOption[]> =>
      (
        await c.get<Array<{ id: string; title: string; artist?: string; durationSec?: number }>>(
          '/admin/catalog/tracks',
          { query: { q, limit: 20 } },
        )
      ).map((x) => ({ id: x.id, name: x.title, hint: x.artist })),
    searchAlbums: async (q: string): Promise<PickOption[]> =>
      (
        await c.get<Array<{ id: string; title: string; artist?: string }>>(
          '/admin/catalog/albums',
          { query: { q, limit: 20 } },
        )
      ).map((x) => ({ id: x.id, name: x.title, hint: x.artist })),
    searchLabels: async (q: string): Promise<PickOption[]> =>
      (
        await c.get<Array<{ id: string; name: string }>>('/admin/partners/labels', {
          query: { q, limit: 50 },
        })
      )
        .filter((l) => !q || l.name.toLowerCase().includes(q.toLowerCase()))
        .map((l) => ({ id: l.id, name: l.name })),
    uploadMedia: (usage: UploadUsage, file: File, onProgress?: (f: number) => void) =>
      upload(
        () => c.post<UploadTicket>('/media/uploads', { usage, ...meta(file) }),
        file,
        onProgress,
      ),
    // ---- reklama
    advertisers: () => c.get<AdvertiserView[]>('/admin/advertisers'),
    createAdvertiser: (b: AdvertiserInput) => c.post<AdvertiserView>('/admin/advertisers', b),
    updateAdvertiser: (id: string, b: Partial<AdvertiserInput>) =>
      c.patch<AdvertiserView>(`/admin/advertisers/${enc(id)}`, b),
    uploadCreative: (file: File, onProgress?: (f: number) => void) =>
      upload(
        () => c.post<UploadTicket>('/admin/ads/creatives/upload', meta(file)),
        file,
        onProgress,
      ),
    deleteCreative: (cid: string) => c.delete(`/admin/ads/creatives/${enc(cid)}`),
    // ---- leybl ↔ artist
    labelArtists: (labelId?: string) =>
      c.get<LabelArtistLink[]>('/admin/partners/label-artists', { query: { labelId } }),
    linkLabelArtist: (b: LabelArtistCreate) => c.post('/admin/partners/label-artists', b),
    unlinkLabelArtist: (id: string, reason: string) =>
      c.delete(`/admin/partners/label-artists/${enc(id)}`, { body: { reason } }),
    // ---- shartnomalar
    countersign: (signatureId: string, note?: string) =>
      c.post<{ id: string; countersignedAt: string }>(
        `/admin/contracts/signatures/${enc(signatureId)}/countersign`,
        note ? { note } : {},
      ),
    // ---- royalti
    platformShares: () => c.get<PlatformShareCurrent>('/admin/royalties/platform-shares/current'),
    platformShare: (holderType: 'artist' | 'label', holderId: string) =>
      c.get<PlatformShareView>('/admin/royalties/platform-shares', {
        query: { holderType, holderId },
      }),
    setPlatformShare: (b: PlatformShareSet) =>
      c.post<PlatformShareView>('/admin/royalties/platform-shares', b),
    addRevenueInput: (periodId: string, b: RevenueInputCreate) =>
      c.post<RoyaltyRevenueInputView>(
        `/admin/royalties/periods/${enc(periodId)}/revenue-inputs`,
        b,
      ),
    statement: (id: string) =>
      c.get<RoyaltyStatementDetail>(`/admin/royalties/statements/${enc(id)}`),
    holds: (status: 'open' | 'resolved' | 'all' = 'all') =>
      c.get<RoyaltyHoldView[]>('/admin/royalties/holds', { query: { status } }),
    createHold: (b: HoldCreate) => c.post<{ id: string }>('/admin/royalties/holds', b),
    resolveHold: (id: string, resolution: 'released' | 'forfeited') =>
      c.post(`/admin/royalties/holds/${enc(id)}/resolve`, { resolution }),
    payoutBatchIds: async (batchId: string): Promise<string[]> =>
      (await c.get<PayoutBatchView>(`/admin/royalties/payout-batches/${enc(batchId)}`)).payouts
        .filter((p) => p.status === 'processing')
        .map((p) => p.id),
    markPayoutsFailed: (batchId: string, payoutIds: string[], reason: string) =>
      c.post(`/admin/royalties/payout-batches/${enc(batchId)}/mark-failed`, { payoutIds, reason }),
    // ---- moderatsiya
    moderationHistory: (itemId: string) =>
      c.get<ModerationHistoryEntry[]>(`/admin/moderation/items/${enc(itemId)}/history`),
    claimModeration: (itemId: string) => c.post(`/admin/moderation/items/${enc(itemId)}/claim`, {}),
    releaseModeration: (itemId: string) =>
      c.post(`/admin/moderation/items/${enc(itemId)}/release`, {}),
    // ---- katalog
    merge: (entityType: MergeEntity, targetId: string, sourceIds: string[]) =>
      c.post('/admin/catalog/merge', { entityType, targetId, sourceIds }),
    // ---- qo'llab-quvvatlash
    uploadSupportAttachment: (file: File, onProgress?: (f: number) => void) =>
      upload(
        () => c.post<UploadTicket>('/admin/support/attachments', meta(file)),
        file,
        onProgress,
      ),
    supportAttachmentUrl: (ticketId: string, assetId: string) =>
      c.get<SignedUrl>(`/admin/support/tickets/${enc(ticketId)}/attachments/${enc(assetId)}`),
    replyTicket: (
      ticketId: string,
      b: { body: string; internal: boolean; attachmentAssetIds: string[]; status?: string },
    ) => c.post(`/admin/support/tickets/${enc(ticketId)}/replies`, b),
    patchTicket: (
      ticketId: string,
      b: { status?: string; priority?: string; assigneeId?: string | null },
    ) => c.patch(`/admin/support/tickets/${enc(ticketId)}`, b),
    // ---- tizim
    searchStatus: () => c.get<SearchStatus>('/admin/search/status'),
    reindexSearch: (entity?: string) =>
      c.post<{ started: boolean; entity: string }>(
        '/admin/search/reindex',
        entity ? { entity } : {},
      ),
    rebuildCharts: (period: 'daily' | 'weekly' | 'monthly') =>
      c.post('/admin/charts/rebuild', { period }),
    recomputeRecommendations: () => c.post('/admin/recommendations/recompute', {}),
    queue: (name: string) => c.get<QueueCounters>('/admin/queues/one', { query: { queue: name } }),
  };
};

export type GapsApi = ReturnType<typeof real>;

let instance: GapsApi | null = null;
export function gapsApi(): GapsApi {
  instance ??= isMockMode() ? mockGaps() : real();
  return instance;
}
