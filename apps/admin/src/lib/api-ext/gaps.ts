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
  BulkImportReport,
  PartnerApplicationPayload,
  PayoutBatchView,
  RoyaltyHoldView,
  RoyaltyRevenueInputView,
  RoyaltyStatementDetail,
  UploadTicket,
} from '@zornavo/shared';
import { adminHttp, isMockMode } from '../api';
import type { ApprovalAck } from './ops';

export interface EnrolmentToken {
  token: string;
  expiresAt: string;
}
export interface SignedUrl {
  url: string;
  expiresAt: string;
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
  trackId: string | null;
  artist: string;
}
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
  trackId: string;
  artist: string;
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
export type AdvertiserInput = Pick<AdvertiserView, 'name' | 'status'> & Partial<Pick<AdvertiserView, 'legalName' | 'taxId' | 'contactEmail' | 'contactPhone'>>;
export type MergeEntity = 'artist' | 'album' | 'track';
export type UploadUsage = 'banner' | 'video' | 'cover' | 'ringtone';

/** Brauzer o'zi qo'yadigan (taqiqlangan) sarlavhalar — XHR'da o'rnatilmaydi. */
const FORBIDDEN_HEADERS = new Set(['content-length', 'host', 'connection']);

function putFile(ticket: UploadTicket, file: File, onProgress?: (f: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(ticket.method, ticket.uploadUrl);
    for (const [k, v] of Object.entries(ticket.headers)) if (!FORBIDDEN_HEADERS.has(k.toLowerCase())) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`upload ${xhr.status}`)));
    xhr.onerror = () => reject(new Error('network'));
    xhr.send(file);
  });
}

const enc = encodeURIComponent;

const real = () => {
  const c = adminHttp();
  /** Imzolangan PUT → storage, so'ng `POST /media/uploads/:id/complete` (hajm tekshiruvi). Qaytadi: asset ID. */
  const upload = async (ticket: () => Promise<UploadTicket>, file: File, onProgress?: (f: number) => void): Promise<string> => {
    const tk = await ticket();
    await putFile(tk, file, onProgress);
    await c.post(`/media/uploads/${enc(tk.assetId)}/complete`, {});
    return tk.assetId;
  };
  const meta = (file: File) => ({ filename: file.name.slice(0, 255), contentType: file.type || 'application/octet-stream', sizeBytes: file.size });
  return {
    // ---- xodim 2FA
    issueEnrolmentToken: (userId: string) => c.post<EnrolmentToken>(`/admin/users/${enc(userId)}/mfa-enrolment-token`, {}),
    requestStaffMfaReset: (userId: string, reason: string) => c.post<ApprovalAck>(`/admin/users/${enc(userId)}/staff-mfa-reset`, { reason }),
    // ---- arizalar
    decryptApplication: (id: string) => c.post<ApplicationDetails>(`/admin/partners/applications/${enc(id)}/decrypt`, {}),
    applicationDocumentUrl: (id: string, assetId: string) => c.get<SignedUrl>(`/admin/partners/applications/${enc(id)}/documents/${enc(assetId)}`),
    decideApplication: (id: string, decision: ApplicationDecision, note?: string) => c.post(`/admin/partners/applications/${enc(id)}/decision`, { decision, ...(note ? { note } : {}) }),
    // ---- video / ringtonlar
    videos: (q?: string) => c.get<AdminVideo[]>('/admin/catalog/videos', { query: { q, limit: 100 } }),
    createVideo: (b: VideoCreate) => c.post<AdminVideo>('/admin/catalog/videos', b),
    patchVideo: (id: string, b: Partial<Pick<AdminVideo, 'title' | 'explicit' | 'status' | 'trackId'>>) => c.patch(`/admin/catalog/videos/${enc(id)}`, b),
    ringtones: (q?: string) => c.get<AdminRingtone[]>('/admin/catalog/ringtones', { query: { q, limit: 100 } }),
    createRingtone: (b: RingtoneCreate) => c.post<AdminRingtone>('/admin/catalog/ringtones', b),
    patchRingtone: (id: string, b: Partial<Pick<AdminRingtone, 'title' | 'status'>>) => c.patch(`/admin/catalog/ringtones/${enc(id)}`, b),
    searchArtists: async (q: string): Promise<PickOption[]> => (await c.get<Array<{ id: string; name: string }>>('/admin/catalog/artists', { query: { q, limit: 20 } })).map((a) => ({ id: a.id, name: a.name })),
    searchTracks: async (q: string): Promise<PickOption[]> =>
      (await c.get<Array<{ id: string; title: string; artist?: string; durationSec?: number }>>('/admin/catalog/tracks', { query: { q, limit: 20 } })).map((x) => ({ id: x.id, name: x.title, hint: x.artist })),
    searchAlbums: async (q: string): Promise<PickOption[]> =>
      (await c.get<Array<{ id: string; title: string; artist?: string }>>('/admin/catalog/albums', { query: { q, limit: 20 } })).map((x) => ({ id: x.id, name: x.title, hint: x.artist })),
    searchLabels: async (q: string): Promise<PickOption[]> =>
      (await c.get<Array<{ id: string; name: string }>>('/admin/partners/labels', { query: { q, limit: 50 } })).filter((l) => !q || l.name.toLowerCase().includes(q.toLowerCase())).map((l) => ({ id: l.id, name: l.name })),
    uploadMedia: (usage: UploadUsage, file: File, onProgress?: (f: number) => void) => upload(() => c.post<UploadTicket>('/media/uploads', { usage, ...meta(file) }), file, onProgress),
    // ---- reklama
    advertisers: () => c.get<AdvertiserView[]>('/admin/advertisers'),
    createAdvertiser: (b: AdvertiserInput) => c.post<AdvertiserView>('/admin/advertisers', b),
    updateAdvertiser: (id: string, b: Partial<AdvertiserInput>) => c.patch<AdvertiserView>(`/admin/advertisers/${enc(id)}`, b),
    uploadCreative: (file: File, onProgress?: (f: number) => void) => upload(() => c.post<UploadTicket>('/admin/ads/creatives/upload', meta(file)), file, onProgress),
    deleteCreative: (cid: string) => c.delete(`/admin/ads/creatives/${enc(cid)}`),
    // ---- leybl ↔ artist
    labelArtists: (labelId?: string) => c.get<LabelArtistLink[]>('/admin/partners/label-artists', { query: { labelId } }),
    linkLabelArtist: (b: LabelArtistCreate) => c.post('/admin/partners/label-artists', b),
    unlinkLabelArtist: (id: string, reason: string) => c.delete(`/admin/partners/label-artists/${enc(id)}`, { body: { reason } }),
    // ---- shartnomalar
    countersign: (signatureId: string, note?: string) => c.post<{ id: string; countersignedAt: string }>(`/admin/contracts/signatures/${enc(signatureId)}/countersign`, note ? { note } : {}),
    // ---- royalti
    addRevenueInput: (periodId: string, b: RevenueInputCreate) => c.post<RoyaltyRevenueInputView>(`/admin/royalties/periods/${enc(periodId)}/revenue-inputs`, b),
    statement: (id: string) => c.get<RoyaltyStatementDetail>(`/admin/royalties/statements/${enc(id)}`),
    holds: (status: 'open' | 'resolved' | 'all' = 'all') => c.get<RoyaltyHoldView[]>('/admin/royalties/holds', { query: { status } }),
    createHold: (b: HoldCreate) => c.post<{ id: string }>('/admin/royalties/holds', b),
    resolveHold: (id: string, resolution: 'released' | 'forfeited') => c.post(`/admin/royalties/holds/${enc(id)}/resolve`, { resolution }),
    payoutBatchIds: async (batchId: string): Promise<string[]> => (await c.get<PayoutBatchView>(`/admin/royalties/payout-batches/${enc(batchId)}`)).payouts.filter((p) => p.status === 'processing').map((p) => p.id),
    markPayoutsFailed: (batchId: string, payoutIds: string[], reason: string) => c.post(`/admin/royalties/payout-batches/${enc(batchId)}/mark-failed`, { payoutIds, reason }),
    // ---- moderatsiya
    moderationHistory: (itemId: string) => c.get<ModerationHistoryEntry[]>(`/admin/moderation/items/${enc(itemId)}/history`),
    claimModeration: (itemId: string) => c.post(`/admin/moderation/items/${enc(itemId)}/claim`, {}),
    releaseModeration: (itemId: string) => c.post(`/admin/moderation/items/${enc(itemId)}/release`, {}),
    // ---- katalog
    merge: (entityType: MergeEntity, targetId: string, sourceIds: string[]) => c.post('/admin/catalog/merge', { entityType, targetId, sourceIds }),
    importJob: (id: string) => c.get<BulkImportReport>(`/admin/catalog/import/${enc(id)}`),
    // ---- qo'llab-quvvatlash
    uploadSupportAttachment: (file: File, onProgress?: (f: number) => void) => upload(() => c.post<UploadTicket>('/admin/support/attachments', meta(file)), file, onProgress),
    supportAttachmentUrl: (ticketId: string, assetId: string) => c.get<SignedUrl>(`/admin/support/tickets/${enc(ticketId)}/attachments/${enc(assetId)}`),
    replyTicket: (ticketId: string, b: { body: string; internal: boolean; attachmentAssetIds: string[]; status?: string }) => c.post(`/admin/support/tickets/${enc(ticketId)}/replies`, b),
    patchTicket: (ticketId: string, b: { status?: string; priority?: string; assigneeId?: string | null }) => c.patch(`/admin/support/tickets/${enc(ticketId)}`, b),
    // ---- tizim
    searchStatus: () => c.get<SearchStatus>('/admin/search/status'),
    reindexSearch: (entity?: string) => c.post<{ started: boolean; entity: string }>('/admin/search/reindex', entity ? { entity } : {}),
    rebuildCharts: (period: 'daily' | 'weekly' | 'monthly') => c.post('/admin/charts/rebuild', { period }),
    recomputeRecommendations: () => c.post('/admin/recommendations/recompute', {}),
    queue: (name: string) => c.get<QueueCounters>('/admin/queues/one', { query: { queue: name } }),
  };
};

export type GapsApi = ReturnType<typeof real>;

const wait = <T,>(v: T, ms = 250) => new Promise<T>((r) => setTimeout(() => r(v), ms));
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

const mock = (): GapsApi => {
  const videos: AdminVideo[] = [
    { id: 'vid_1', title: 'Yor-yor (rasmiy klip)', type: 'music_video', source: 'youtube', youtubeVideoId: 'dQw4w9WgXcQ', status: 'published', explicit: false, viewCount: 128400, createdAt: ago(60 * 24 * 12), trackId: 'trk_1', artist: 'Shahzoda' },
    { id: 'vid_2', title: 'Bahor (jonli ijro)', type: 'live', source: 'upload', youtubeVideoId: null, status: 'draft', explicit: false, viewCount: 0, createdAt: ago(60 * 5), trackId: null, artist: 'Guruh “Bahor”' },
    { id: 'vid_3', title: 'Tun (lyric video)', type: 'lyric_video', source: 'youtube', youtubeVideoId: 'aqz-KE-bpKQ', status: 'taken_down', explicit: true, viewCount: 9800, createdAt: ago(60 * 24 * 40), trackId: 'trk_7', artist: 'DJ Temur' },
  ];
  const ringtones: AdminRingtone[] = [
    { id: 'rt_1', title: 'Yor-yor — naqarot', status: 'published', startMs: 45_000, durationMs: 30_000, downloadCount: 3120, trackId: 'trk_1', artist: 'Shahzoda' },
    { id: 'rt_2', title: 'Sevgi — kirish', status: 'draft', startMs: 0, durationMs: 20_000, downloadCount: 0, trackId: 'trk_3', artist: 'Sevara Nazarxon' },
  ];
  const advertisers: AdvertiserView[] = [
    { id: 'adv_1', name: 'Uzum Market', legalName: '"UZUM MARKET" MChJ', taxId: '309123456', contactEmail: 'ads@uzum.example', contactPhone: '+998712000000', status: 'active', campaigns: 3, createdAt: ago(60 * 24 * 90) } as AdvertiserView,
    { id: 'adv_2', name: 'Korzinka', legalName: null, taxId: null, contactEmail: null, contactPhone: null, status: 'pending', campaigns: 0, createdAt: ago(60 * 24 * 2) } as AdvertiserView,
  ];
  const links: LabelArtistLink[] = [
    { id: 'la_1', labelId: 'lbl_1', label: 'Oltin Nota Records', artistId: 'art_1', artist: 'Shahzoda', status: 'active', canUpload: true, canEditProfile: true, canViewRevenue: true, startedAt: ago(60 * 24 * 200), endedAt: null, endedReason: null },
    { id: 'la_2', labelId: 'lbl_2', label: 'Tarona Music', artistId: 'art_3', artist: 'Sevara Nazarxon', status: 'active', canUpload: true, canEditProfile: false, canViewRevenue: false, startedAt: ago(60 * 24 * 60), endedAt: null, endedReason: null },
    { id: 'la_3', labelId: 'lbl_1', label: 'Oltin Nota Records', artistId: 'art_5', artist: 'Ulug‘bek Rahmatullayev', status: 'ended', canUpload: true, canEditProfile: true, canViewRevenue: true, startedAt: ago(60 * 24 * 400), endedAt: ago(60 * 24 * 30), endedReason: 'Shartnoma muddati tugadi' },
  ];
  const holds: RoyaltyHoldView[] = [
    { id: 'hld_1', trackId: 'trk_4', trackTitle: 'Oydin kechalar', validFrom: ago(60 * 24 * 45), validTo: null, reason: 'Mualliflik nizosi (takedown #142)', claimId: null, resolution: null, resolvedAt: null, heldMinor: '48250000', createdAt: ago(60 * 24 * 45) },
    { id: 'hld_2', trackId: 'trk_9', trackTitle: 'Navro‘z', validFrom: ago(60 * 24 * 100), validTo: ago(60 * 24 * 70), reason: 'Split kelishmovchiligi', claimId: null, resolution: 'released', resolvedAt: ago(60 * 24 * 69), heldMinor: '1200000', createdAt: ago(60 * 24 * 100) },
  ];
  const ART = ['Shahzoda', 'Sevara Nazarxon', 'Ozodbek Nazarbekov', 'Rayhon', 'DJ Temur', 'Guruh “Bahor”', 'Ulug‘bek Rahmatullayev'];
  const TRK = ['Yor-yor', 'Sevgi', 'Bahor', 'Oydin kechalar', 'Tun', 'Navro‘z', 'Samarqand'];
  const filter = (arr: string[], q: string, p: string): PickOption[] => arr.map((n, i) => ({ id: `${p}_${i + 1}`, name: n, hint: p === 'trk' ? ART[i % ART.length] : undefined })).filter((o) => !q || o.name.toLowerCase().includes(q.toLowerCase()));
  const tickets = new Map<string, Array<{ id: string; filename: string }>>();
  const history: ModerationHistoryEntry[] = [
    { id: 'mh_1', action: 'comment', fromStatus: null, toStatus: 'pending', reason: null, note: 'Avtomatik tekshiruv: ISRC mos', moderator: null, at: ago(240) },
    { id: 'mh_2', action: 'assign', fromStatus: 'pending', toStatus: 'in_review', reason: null, note: null, moderator: 'Dilnoza Karimova', at: ago(90) },
    { id: 'mh_3', action: 'request_changes', fromStatus: 'in_review', toStatus: 'changes_requested', reason: 'metadata', note: 'Muqova o‘lchami 3000×3000 bo‘lsin', moderator: 'Dilnoza Karimova', at: ago(80) },
    { id: 'mh_4', action: 'escalate', fromStatus: 'changes_requested', toStatus: 'pending', reason: null, note: 'Mualliflik huquqi bo‘yicha qo‘shimcha tekshiruv', moderator: 'Bobur Aliyev', at: ago(30) },
  ];
  return {
    issueEnrolmentToken: async () => wait({ token: 'zv-enrol-7Hq2-MOCK-9fKd-x3Lp-a8Wm-Q1zR', expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString() }, 400),
    requestStaffMfaReset: async () => wait({ approvalRequired: true as const, approvalRequest: { id: mockId('apr'), action: 'staff.mfa_reset', status: 'pending' } }, 400),
    decryptApplication: async (id) =>
      wait(
        id.endsWith('3') || id.endsWith('6') || id.endsWith('9')
          ? { id, kind: 'label' as const, payload: { kind: 'label' as const, legalName: '"SADO RECORDS" MChJ', stir: '307456123', directorFullName: 'Rustam Yusupov', phone: '+998901112233', email: 'info@sado.example', legalAddress: 'Toshkent sh., Yunusobod t., 4-mavze, 12-uy', bankAccount: '20208000900123456001', bankMfo: '00873' }, documents: ['doc_1', 'doc_2'], files: [{ id: 'doc_1', filename: 'guvohnoma.pdf', mimeType: 'application/pdf', sizeBytes: 482_113 }, { id: 'doc_2', filename: 'direktor-pasport.jpg', mimeType: 'image/jpeg', sizeBytes: 1_204_551 }] }
          : { id, kind: 'artist' as const, payload: { kind: 'artist' as const, fullName: 'Asal Karimova', birthDate: '1998-04-17', phone: '+998901234567', email: 'asal@example.com', pinfl: '31704980123456', passportSeries: 'AB1234567', address: 'Samarqand sh., Registon ko‘chasi, 5', bank: { holderName: 'ASAL KARIMOVA', bankName: 'Kapitalbank', account: '20218000400111222003', mfo: '01018' } }, documents: ['doc_1'], files: [{ id: 'doc_1', filename: 'pasport.pdf', mimeType: 'application/pdf', sizeBytes: 731_002 }] },
        500,
      ),
    applicationDocumentUrl: async () => wait({ url: 'data:application/pdf;base64,JVBERi0xLjQKJcTl8uXrCjEgMCBvYmoKPDwvVHlwZS9DYXRhbG9nPj4KZW5kb2JqCnRyYWlsZXIKPDwvUm9vdCAxIDAgUj4+CiUlRU9G', expiresAt: new Date(Date.now() + 60_000).toISOString() }, 300),
    decideApplication: async () => wait({ ok: true }),
    videos: async (q) => wait(videos.filter((v) => !q || v.title.toLowerCase().includes(q.toLowerCase())).map((v) => ({ ...v }))),
    createVideo: async (b) => {
      const v: AdminVideo = { id: mockId('vid'), title: b.title, type: b.type, source: b.youtubeUrl ? 'youtube' : 'upload', youtubeVideoId: b.youtubeUrl ? 'mock' : null, status: b.publish ? 'published' : 'draft', explicit: b.explicit, viewCount: 0, createdAt: nowIso(), trackId: b.trackId ?? null, artist: ART[Number(b.artistId.split('_')[1] ?? 1) - 1] ?? '—' };
      videos.unshift(v);
      return wait(v);
    },
    patchVideo: async (id, b) => {
      const v = videos.find((x) => x.id === id);
      if (v) Object.assign(v, b);
      return wait(v);
    },
    ringtones: async (q) => wait(ringtones.filter((r) => !q || r.title.toLowerCase().includes(q.toLowerCase())).map((r) => ({ ...r }))),
    createRingtone: async (b) => {
      const r: AdminRingtone = { id: mockId('rt'), title: b.title, status: b.publish ? 'published' : 'draft', startMs: b.startMs, durationMs: b.durationMs, downloadCount: 0, trackId: b.trackId, artist: '—' };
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
    searchAlbums: async (q) => wait(filter(['Bahor (Deluxe)', 'Oltin kuz', 'Navo', 'Yo‘llar'], q, 'alb'), 150),
    searchLabels: async (q) => wait(filter(['Oltin Nota Records', 'Tarona Music', 'Sado Records'], q, 'lbl'), 150),
    uploadMedia: async (_u, file, onProgress) => mockUpload(file, onProgress),
    advertisers: async () => wait(advertisers.map((a) => ({ ...a }))),
    createAdvertiser: async (b) => {
      const a = { id: mockId('adv'), legalName: null, taxId: null, contactEmail: null, contactPhone: null, campaigns: 0, createdAt: nowIso(), ...b } as AdvertiserView;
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
    labelArtists: async (labelId) => wait(links.filter((l) => !labelId || l.labelId === labelId).map((l) => ({ ...l }))),
    linkLabelArtist: async (b) => {
      if (links.some((l) => l.labelId === b.labelId && l.artistId === b.artistId && l.status === 'active')) throw Object.assign(new Error('ALREADY_LINKED'), { status: 409, code: 'ALREADY_LINKED' });
      links.unshift({ id: mockId('la'), ...b, label: ['Oltin Nota Records', 'Tarona Music', 'Sado Records'][Number(b.labelId.split('_')[1] ?? 1) - 1] ?? '—', artist: ART[Number(b.artistId.split('_')[1] ?? 1) - 1] ?? '—', status: 'active', startedAt: nowIso(), endedAt: null, endedReason: null });
      return wait({ ok: true });
    },
    unlinkLabelArtist: async (id, reason) => {
      const l = links.find((x) => x.id === id);
      if (l) Object.assign(l, { status: 'ended', endedAt: nowIso(), endedReason: reason });
      return wait(undefined);
    },
    countersign: async (id) => wait({ id, countersignedAt: nowIso() }),
    addRevenueInput: async (periodId, b) => wait({ id: mockId('rev'), periodId, ...b, description: b.description, originalCurrency: 'UZS', originalAmountMinor: null, fxRate: '1', createdAt: nowIso() } as unknown as RoyaltyRevenueInputView),
    statement: async (id) =>
      wait({
        id, runId: 'run_1', holderType: 'artist', holderId: 'art_1', holderName: 'Shahzoda', countedPlays: 182_340, heldPlays: 1_200, sharePpm: 41_250, amountMinor: '1840025000', heldAmountMinor: '12000000', status: 'draft',
        lines: [
          { trackId: 'trk_1', trackTitle: 'Yor-yor', splitId: null, shareBps: 10_000, countedPlays: 120_400, heldPlays: 0, premiumPlays: 30_100, amountMinor: '1214500000', heldAmountMinor: '0' },
          { trackId: 'trk_4', trackTitle: 'Oydin kechalar', splitId: 'spl_1', shareBps: 6_000, countedPlays: 61_940, heldPlays: 1_200, premiumPlays: 15_300, amountMinor: '625525000', heldAmountMinor: '12000000' },
        ],
      } as unknown as RoyaltyStatementDetail),
    holds: async (status = 'all') => wait(holds.filter((h) => status === 'all' || (status === 'open' ? !h.resolution : !!h.resolution)).map((h) => ({ ...h }))),
    createHold: async (b) => {
      const h: RoyaltyHoldView = { id: mockId('hld'), trackId: b.trackId, trackTitle: TRK[Number(b.trackId.split('_')[1] ?? 1) - 1] ?? '—', validFrom: b.validFrom, validTo: b.validTo ?? null, reason: b.reason, claimId: null, resolution: null, resolvedAt: null, heldMinor: '0', createdAt: nowIso() };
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
    importJob: async (id) => wait({ jobId: id, dryRun: false, status: 'completed', totalRows: 12, validRows: 11, failedRows: 1, createdTracks: 11, rows: [{ row: 4, status: 'failed', errors: ['isrc_duplicate'], entityId: null }] } as unknown as BulkImportReport),
    uploadSupportAttachment: async (file, onProgress) => {
      const id = await mockUpload(file, onProgress);
      tickets.set(id, [{ id, filename: file.name }]);
      return id;
    },
    supportAttachmentUrl: async () => wait({ url: 'data:text/plain;charset=utf-8,Zornavo%20mock%20attachment', expiresAt: new Date(Date.now() + 60_000).toISOString() }),
    replyTicket: async () => wait({ ok: true }),
    patchTicket: async () => wait({ ok: true }),
    searchStatus: async () => wait({ enabled: true, healthy: true, prefix: 'zv_dev' }),
    reindexSearch: async (entity) => wait({ started: true, entity: entity ?? 'all' }, 400),
    rebuildCharts: async () => wait({ ok: true }, 400),
    recomputeRecommendations: async () => wait({ ok: true }, 400),
    queue: async (name) => wait({ name, waiting: 3, active: 1, failed: 0, delayed: 0, completed: 1240 }),
  };
};

let instance: GapsApi | null = null;
export function gapsApi(): GapsApi {
  instance ??= isMockMode() ? mock() : real();
  return instance;
}
