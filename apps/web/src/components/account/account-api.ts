import {
  accountDeletionStatusSchema,
  dataExportDownloadSchema,
  dataRequestListSchema,
  dataRequestSchema,
  reportResultSchema,
  uploadTicketSchema,
  userSupportTicketDetailSchema,
  userSupportTicketListSchema,
  type AccountDeletionStatus,
  type CreateReport,
  type CreateSupportTicket,
  type DataExportDownload,
  type DataRequestView,
  type ReportResult,
  type SupportReply,
  type UserSupportTicket,
  type UserSupportTicketDetail,
} from '@zornavo/shared';
import type { ZodType } from 'zod';
import { ApiError, ERROR_CODES } from '@/lib/api/errors';
import { authHeaders } from '@/lib/api/http';
import { getRuntimeConfig } from '@/lib/runtime-config';

/**
 * Akkaunt API: maxfiylik (`/me/data-*`, `/me/account-deletion`), qo'llab-quvvatlash (`/support/*`) va
 * shikoyatlar (`/reports`). Kontrakt: `@zornavo/shared` contracts/account.
 */
export interface AccountApi {
  dataRequests(): Promise<DataRequestView[]>;
  requestExport(): Promise<DataRequestView>;
  exportDownload(id: string): Promise<DataExportDownload>;
  deletionStatus(): Promise<AccountDeletionStatus>;
  requestDeletion(reason?: string): Promise<DataRequestView>;
  cancelDeletion(): Promise<DataRequestView>;
  /** SMS bilan qayta tasdiqlash: kod yuborish (`POST /auth/step-up/sms`). */
  sendStepUpSms(): Promise<void>;
  tickets(): Promise<UserSupportTicket[]>;
  ticket(id: string): Promise<UserSupportTicketDetail>;
  createTicket(input: CreateSupportTicket): Promise<UserSupportTicketDetail>;
  replyTicket(id: string, input: SupportReply): Promise<UserSupportTicketDetail>;
  resolveTicket(id: string): Promise<UserSupportTicketDetail>;
  /** Ilovani maxfiy bucketga yuklaydi va `assetId` qaytaradi. */
  uploadAttachment(file: File): Promise<string>;
  attachmentUrl(ticketId: string, assetId: string): Promise<DataExportDownload>;
  report(input: CreateReport): Promise<ReportResult>;
}

const currentLocale = () =>
  (typeof document !== 'undefined' ? document.documentElement.lang : '') || 'uz-Latn';

export function createHttpAccountApi(baseUrl: string): AccountApi {
  async function req<T>(
    path: string,
    opts: { method?: string; body?: unknown; schema?: ZodType<T> } = {},
  ): Promise<T> {
    const method = opts.method ?? 'GET';
    const send = () =>
      fetch(`${baseUrl}${path}`, {
        method,
        credentials: 'include',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Accept-Language': currentLocale(),
          ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...authHeaders(method),
        },
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      });
    let res: Response;
    try {
      res = await send();
      if (res.status === 401) {
        // Sessiyani yangilab bir marta qayta urinish (asosiy klient bilan bir xil oqim).
        const r = await fetch(`${baseUrl}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', ...authHeaders('POST') },
          body: '{}',
        });
        if (r.ok) res = await send();
      }
    } catch {
      throw new ApiError({ statusCode: 0, code: ERROR_CODES.network, message: 'Network error' });
    }
    if (!res.ok) throw ApiError.from(await res.json().catch(() => null), res.status);
    if (!opts.schema || res.status === 204) return undefined as T;
    const parsed = opts.schema.safeParse(await res.json());
    if (!parsed.success)
      throw new ApiError({
        statusCode: res.status,
        code: ERROR_CODES.invalidResponse,
        message: 'Invalid response',
      });
    return parsed.data;
  }
  const id = encodeURIComponent;
  return {
    dataRequests: async () =>
      (await req('/me/data-requests', { schema: dataRequestListSchema })).items,
    requestExport: () =>
      req('/me/data-export', { method: 'POST', body: {}, schema: dataRequestSchema }),
    exportDownload: (rid) =>
      req(`/me/data-requests/${id(rid)}/download`, { schema: dataExportDownloadSchema }),
    deletionStatus: () => req('/me/account-deletion', { schema: accountDeletionStatusSchema }),
    requestDeletion: (reason) =>
      req('/me/account-deletion', {
        method: 'POST',
        body: reason ? { reason } : {},
        schema: dataRequestSchema,
      }),
    cancelDeletion: () =>
      req('/me/account-deletion', { method: 'DELETE', schema: dataRequestSchema }),
    sendStepUpSms: async () => {
      await req('/auth/step-up/sms', { method: 'POST', body: {} });
    },
    tickets: async () =>
      (await req('/support/tickets?limit=50', { schema: userSupportTicketListSchema })).items,
    ticket: (tid) => req(`/support/tickets/${id(tid)}`, { schema: userSupportTicketDetailSchema }),
    createTicket: (input) =>
      req('/support/tickets', {
        method: 'POST',
        body: input,
        schema: userSupportTicketDetailSchema,
      }),
    replyTicket: (tid, input) =>
      req(`/support/tickets/${id(tid)}/messages`, {
        method: 'POST',
        body: input,
        schema: userSupportTicketDetailSchema,
      }),
    resolveTicket: (tid) =>
      req(`/support/tickets/${id(tid)}/resolve`, {
        method: 'POST',
        body: {},
        schema: userSupportTicketDetailSchema,
      }),
    uploadAttachment: async (file) => {
      const ticket = await req('/support/attachments', {
        method: 'POST',
        body: { filename: file.name, contentType: file.type, sizeBytes: file.size },
        schema: uploadTicketSchema,
      });
      let put: Response;
      try {
        put = await fetch(ticket.uploadUrl, { method: 'PUT', headers: ticket.headers, body: file });
      } catch {
        throw new ApiError({ statusCode: 0, code: ERROR_CODES.network, message: 'Upload failed' });
      }
      if (!put.ok)
        throw new ApiError({
          statusCode: put.status,
          code: 'UPLOAD_FAILED',
          message: 'Upload failed',
        });
      await req(`/media/uploads/${id(ticket.assetId)}/complete`, { method: 'POST', body: {} });
      return ticket.assetId;
    },
    attachmentUrl: (tid, aid) =>
      req(`/support/tickets/${id(tid)}/attachments/${id(aid)}`, {
        schema: dataExportDownloadSchema,
      }),
    report: (input) => req('/reports', { method: 'POST', body: input, schema: reportResultSchema }),
  };
}

let instance: AccountApi | null = null;
/** Mock rejimda (faqat dev/demo build) — namuna ma'lumotlar, aks holda haqiqiy API. */
export function accountApi(): AccountApi {
  if (instance) return instance;
  const config = getRuntimeConfig();
  if (process.env.ZORNAVO_MOCKS_COMPILED === 'true' && config.useMocks) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    instance = (
      require('./account-mock') as typeof import('./account-mock')
    ).createMockAccountApi();
  } else {
    instance = createHttpAccountApi(config.apiUrl);
  }
  return instance;
}

/** Faqat https (yoki dev'da localhost) havolalarni ochish — imzolangan yuklab olish havolalari uchun. */
export function isSafeDownloadUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' ||
      (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))
    );
  } catch {
    return false;
  }
}
