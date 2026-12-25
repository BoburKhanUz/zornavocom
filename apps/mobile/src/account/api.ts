import {
  accountDeletionStatusSchema,
  clientPlaylistSummarySchema,
  dataExportDownloadSchema,
  dataRequestListSchema,
  dataRequestSchema,
  reportResultSchema,
  supportAttachmentLimitsSchema,
  SUPPORT_ATTACHMENT_ENDPOINTS,
  type SupportAttachmentLimits,
  uploadTicketSchema,
  userMeSchema,
  userSupportTicketDetailSchema,
  userSupportTicketListSchema,
  type AccountDeletionStatus,
  type ClientPlaylistSummary,
  type CreateReport,
  type CreateSupportTicket,
  type DataExportDownload,
  type DataRequestView,
  type ReportResult,
  type SupportReply,
  type UserMe,
  type UserSupportTicket,
  type UserSupportTicketDetail,
} from '@zornavo/shared';
import { client } from '@/api';
import { ApiError, ERROR_CODES } from '@/api/errors';
import { env } from '@/lib/env';

export type StepUpInput =
  { method: 'password'; password: string } | { method: 'sms' | 'totp'; code: string };
export interface PlaylistPatch {
  title?: string;
  description?: string | null;
  visibility?: 'public' | 'unlisted' | 'private';
}
/** Yuklanadigan lokal fayl (rasm tanlagich / hujjat). */
export interface LocalFile {
  uri: string;
  name: string;
  type: string;
  size: number;
}

/** Mobil akkaunt klienti: maxfiylik, qayta tasdiqlash, murojaatlar, shikoyatlar (kontrakt: `@zornavo/shared` contracts/account). */
export interface MobileAccountApi {
  dataRequests(): Promise<DataRequestView[]>;
  requestExport(): Promise<DataRequestView>;
  exportDownload(id: string): Promise<DataExportDownload>;
  deletionStatus(): Promise<AccountDeletionStatus>;
  requestDeletion(reason?: string): Promise<DataRequestView>;
  cancelDeletion(): Promise<DataRequestView>;
  stepUp(input: StepUpInput): Promise<void>;
  sendStepUpSms(): Promise<void>;
  tickets(): Promise<UserSupportTicket[]>;
  ticket(id: string): Promise<UserSupportTicketDetail>;
  createTicket(input: CreateSupportTicket): Promise<UserSupportTicketDetail>;
  replyTicket(id: string, input: SupportReply): Promise<UserSupportTicketDetail>;
  resolveTicket(id: string): Promise<UserSupportTicketDetail>;
  /** Murojaat ilovalari chegaralari (`GET /support/limits`, settings'dan): turlar, hajm, soni. */
  supportLimits(): Promise<SupportAttachmentLimits>;
  /** Ilovani yuklaydi (`onProgress` — 0..1, PUT yuklash jarayoni) va `assetId` qaytaradi. */
  uploadAttachment(file: LocalFile, onProgress?: (fraction: number) => void): Promise<string>;
  attachmentUrl(ticketId: string, assetId: string): Promise<DataExportDownload>;
  report(input: CreateReport): Promise<ReportResult>;
}

const enc = encodeURIComponent;

/** Lokal faylni imzolangan URL'ga PUT qiladi (mock rejimda `mock://` — yuborilmaydi). */
async function putFile(uploadUrl: string, headers: Record<string, string>, file: LocalFile) {
  if (uploadUrl.startsWith('mock://')) return;
  let res: Response;
  try {
    const blob = await (await fetch(file.uri)).blob();
    res = await fetch(uploadUrl, { method: 'PUT', headers, body: blob });
  } catch {
    throw new ApiError(0, ERROR_CODES.network, 'Upload failed');
  }
  if (!res.ok) throw new ApiError(res.status, 'UPLOAD_FAILED', 'Upload failed');
}

/**
 * Yuklash jarayoni bilan PUT (XMLHttpRequest `upload.onprogress` — RN va web'da ishlaydi; `fetch` jarayonni bermaydi).
 * Mock rejimda (`mock://`) yuborilmaydi.
 */
export function putFileWithProgress(
  uploadUrl: string,
  headers: Record<string, string>,
  file: LocalFile,
  onProgress: (fraction: number) => void,
): Promise<void> {
  if (uploadUrl.startsWith('mock://')) {
    onProgress(1);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(Math.min(1, e.loaded / e.total));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve();
      } else reject(new ApiError(xhr.status, 'UPLOAD_FAILED', 'Upload failed'));
    };
    xhr.onerror = () => reject(new ApiError(0, ERROR_CODES.network, 'Upload failed'));
    // RN: `{ uri, name, type }` ko'rinishidagi tana fayl sifatida yuboriladi (blob'ga o'qimasdan).
    xhr.send({ uri: file.uri, name: file.name, type: file.type } as unknown as Blob);
  });
}

/**
 * Rasm yuklash (`/media/uploads` → PUT → complete). Asosiy klient orqali, shuning uchun mock rejimda
 * mock server javob beradi.
 */
export async function uploadImage(
  file: LocalFile,
  usage: 'avatar' | 'playlist_cover',
): Promise<string> {
  const ticket = await client.post(
    '/media/uploads',
    { usage, contentType: file.type, sizeBytes: file.size, filename: file.name },
    { auth: 'required', schema: uploadTicketSchema },
  );
  await putFile(ticket.uploadUrl, ticket.headers, file);
  // Mock rejimda lokal URI mock serverga beriladi (real API'ga yuborilmaydi).
  await client.post(
    `/media/uploads/${enc(ticket.assetId)}/complete`,
    ticket.uploadUrl.startsWith('mock://') ? { mockUri: file.uri } : {},
    { auth: 'required' },
  );
  return ticket.assetId;
}

export const profileApi = {
  setAvatar: (assetId: string | null): Promise<UserMe> =>
    assetId
      ? client.request('PUT', '/me/avatar', {
          body: { assetId },
          auth: 'required',
          schema: userMeSchema,
        })
      : client.del('/me/avatar', { auth: 'required', schema: userMeSchema }),
};

export const playlistEditApi = {
  update: (id: string, patch: PlaylistPatch): Promise<ClientPlaylistSummary> =>
    client.patch(`/playlists/${enc(id)}`, patch, {
      auth: 'required',
      schema: clientPlaylistSummarySchema,
    }),
  setCover: (id: string, assetId: string | null): Promise<ClientPlaylistSummary> =>
    assetId
      ? client.request('PUT', `/playlists/${enc(id)}/cover`, {
          body: { assetId },
          auth: 'required',
          schema: clientPlaylistSummarySchema,
        })
      : client.del(`/playlists/${enc(id)}/cover`, {
          auth: 'required',
          schema: clientPlaylistSummarySchema,
        }),
  rotateShareLink: (id: string): Promise<ClientPlaylistSummary> =>
    client.post(
      `/playlists/${enc(id)}/share-token`,
      {},
      { auth: 'required', schema: clientPlaylistSummarySchema },
    ),
  remove: (id: string) => client.del(`/playlists/${enc(id)}`, { auth: 'required' }),
};

export function createHttpAccountApi(): MobileAccountApi {
  const auth = { auth: 'required' as const };
  return {
    dataRequests: async () =>
      (await client.get('/me/data-requests', { ...auth, schema: dataRequestListSchema })).items,
    requestExport: () => client.post('/me/data-export', {}, { ...auth, schema: dataRequestSchema }),
    exportDownload: (id) =>
      client.get(`/me/data-requests/${enc(id)}/download`, {
        ...auth,
        schema: dataExportDownloadSchema,
      }),
    deletionStatus: () =>
      client.get('/me/account-deletion', { ...auth, schema: accountDeletionStatusSchema }),
    requestDeletion: (reason) =>
      client.post('/me/account-deletion', reason ? { reason } : {}, {
        ...auth,
        schema: dataRequestSchema,
      }),
    cancelDeletion: () =>
      client.del('/me/account-deletion', { ...auth, schema: dataRequestSchema }),
    stepUp: async (input) => {
      await client.post('/auth/step-up', input, auth);
    },
    sendStepUpSms: async () => {
      await client.post('/auth/step-up/sms', {}, auth);
    },
    tickets: async () =>
      (
        await client.get('/support/tickets?limit=50', {
          ...auth,
          schema: userSupportTicketListSchema,
        })
      ).items,
    ticket: (id) =>
      client.get(`/support/tickets/${enc(id)}`, { ...auth, schema: userSupportTicketDetailSchema }),
    createTicket: (input) =>
      client.post('/support/tickets', input, { ...auth, schema: userSupportTicketDetailSchema }),
    replyTicket: (id, input) =>
      client.post(`/support/tickets/${enc(id)}/messages`, input, {
        ...auth,
        schema: userSupportTicketDetailSchema,
      }),
    resolveTicket: (id) =>
      client.post(
        `/support/tickets/${enc(id)}/resolve`,
        {},
        { ...auth, schema: userSupportTicketDetailSchema },
      ),
    supportLimits: () =>
      client.get(SUPPORT_ATTACHMENT_ENDPOINTS.limits, {
        ...auth,
        schema: supportAttachmentLimitsSchema,
      }),
    uploadAttachment: async (file, onProgress) => {
      const ticket = await client.post(
        '/support/attachments',
        { filename: file.name, contentType: file.type, sizeBytes: file.size },
        { ...auth, schema: uploadTicketSchema },
      );
      if (onProgress) await putFileWithProgress(ticket.uploadUrl, ticket.headers, file, onProgress);
      else await putFile(ticket.uploadUrl, ticket.headers, file);
      await client.post(`/media/uploads/${enc(ticket.assetId)}/complete`, {}, auth);
      return ticket.assetId;
    },
    attachmentUrl: (tid, aid) =>
      client.get(`/support/tickets/${enc(tid)}/attachments/${enc(aid)}`, {
        ...auth,
        schema: dataExportDownloadSchema,
      }),
    report: (input) => client.post('/reports', input, { ...auth, schema: reportResultSchema }),
  };
}

let instance: MobileAccountApi | null = null;
export function accountApi(): MobileAccountApi {
  if (!instance) {
    instance = env.useMocks
      ? // eslint-disable-next-line @typescript-eslint/no-require-imports
        (require('./mock') as typeof import('./mock')).createMockAccountApi()
      : createHttpAccountApi();
  }
  return instance;
}

/** Faqat https havolalar (mock/dev'da localhost). */
export function isSafeDownloadUrl(url: string): boolean {
  return (
    /^https:\/\//i.test(url) || (env.useMocks && /^http:\/\/(localhost|127\.0\.0\.1)/.test(url))
  );
}

export const accountKeys = {
  dataRequests: ['account', 'data-requests'] as const,
  deletion: ['account', 'deletion'] as const,
  tickets: ['account', 'tickets'] as const,
  supportLimits: ['account', 'support-limits'] as const,
  ticket: (id: string) => ['account', 'ticket', id] as const,
};

/** Maxfiy havola (web sahifa: `/playlist/shared/:token`). */
export const sharedPlaylistUrl = (base: string, token: string) =>
  `${base.replace(/\/$/, '')}/playlist/shared/${encodeURIComponent(token)}`;

/** Shikoyat ekrani havolasi. */
export const reportHref = (
  type: 'track' | 'album' | 'artist' | 'playlist' | 'user' | 'comment',
  id: string,
  title?: string,
) =>
  `/report?type=${type}&id=${encodeURIComponent(id)}${title ? `&title=${encodeURIComponent(title)}` : ''}`;
