/**
 * Akkaunt API mock'i (faqat dev/demo build, `NEXT_PUBLIC_USE_MOCKS=true`): maxfiylik so'rovlari, murojaatlar,
 * shikoyatlar. Holat xotirada (ilova qayta ochilganda namuna holatiga qaytadi).
 */
import {
  REPORT_REASONS_BY_TARGET,
  SUPPORT_LIMITS,
  type DataRequestView,
  type ReauthMethod,
  type UserSupportTicketDetail,
} from '@zornavo/shared';
import { ApiError } from '@/api/errors';
import type { MobileAccountApi } from './api';

interface MockState {
  requests: DataRequestView[];
  tickets: UserSupportTicketDetail[];
  reports: string[];
  graceDays: number;
}

/** Mock chegaralar (API standarti — `settings.support_attachment_limits`). */
export const MOCK_SUPPORT_LIMITS = {
  maxBytes: SUPPORT_LIMITS.attachmentMaxBytes,
  maxCount: SUPPORT_LIMITS.attachmentsMax,
  types: [...SUPPORT_LIMITS.attachmentTypes],
};

const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
let seq = 0;
const uid = () =>
  `00000000-0000-4000-a000-${String(Date.now() + ++seq)
    .slice(-12)
    .padStart(12, '0')}`;

const seed = (): MockState => ({
  graceDays: 14,
  reports: [],
  requests: [
    {
      id: '00000000-0000-4000-a000-000000000001',
      type: 'export',
      status: 'completed',
      createdAt: ago(30),
      processedAt: ago(29),
      scheduledFor: null,
      expiresAt: inDays(6),
      downloadReady: true,
    },
    {
      id: '00000000-0000-4000-a000-000000000002',
      type: 'export',
      status: 'completed',
      createdAt: ago(24 * 40),
      processedAt: ago(24 * 40 - 1),
      scheduledFor: null,
      expiresAt: ago(24 * 33),
      downloadReady: false,
    },
  ],
  tickets: [
    {
      id: '00000000-0000-4000-a000-000000000101',
      number: 1042,
      subject: 'Toʻlov oʻtdi, lekin Premium yoqilmadi',
      category: 'payment',
      status: 'pending_user',
      createdAt: ago(26),
      updatedAt: ago(3),
      lastMessageAt: ago(3),
      awaitingYou: true,
      messages: [
        {
          id: '00000000-0000-4000-a000-000000000111',
          fromStaff: false,
          body: 'Kecha Payme orqali 1 oylik Premium uchun toʻladim, pul yechildi, lekin ilovada hali ham bepul tarif.',
          attachments: [
            {
              id: '00000000-0000-4000-a000-000000000199',
              filename: 'chek.png',
              contentType: 'image/png',
            },
          ],
          createdAt: ago(26),
        },
        {
          id: '00000000-0000-4000-a000-000000000112',
          fromStaff: true,
          body: 'Assalomu alaykum! Toʻlovingizni topdik va Premium yoqildi. Ilovani qayta ochib koʻring — hammasi joyidami?',
          attachments: [],
          createdAt: ago(3),
        },
      ],
    },
    {
      id: '00000000-0000-4000-a000-000000000102',
      number: 987,
      subject: 'Qoʻshiq matni notoʻgʻri koʻrsatilmoqda',
      category: 'content',
      status: 'resolved',
      createdAt: ago(24 * 9),
      updatedAt: ago(24 * 8),
      lastMessageAt: ago(24 * 8),
      awaitingYou: false,
      messages: [
        {
          id: '00000000-0000-4000-a000-000000000121',
          fromStaff: false,
          body: '“Toshkent oqshomi” qoʻshigʻida matn qoʻshiqdan oldinroq ketyapti.',
          attachments: [],
          createdAt: ago(24 * 9),
        },
        {
          id: '00000000-0000-4000-a000-000000000122',
          fromStaff: true,
          body: 'Rahmat! Matn sinxronlashi tuzatildi.',
          attachments: [],
          createdAt: ago(24 * 8),
        },
      ],
    },
  ],
});

export function createMockAccountApi(latencyMs = 300): MobileAccountApi {
  const state: MockState = seed();
  const save = () => undefined;
  const delay = <T>(fn: () => T) =>
    new Promise<T>((resolve, reject) =>
      setTimeout(() => {
        try {
          resolve(fn());
        } catch (e) {
          reject(e);
        }
      }, latencyMs),
    );
  const fail = (statusCode: number, code: string): never => {
    throw new ApiError(statusCode, code, code);
  };
  const ticketOf = (id: string) => state.tickets.find((t) => t.id === id) ?? fail(404, 'NOT_FOUND');
  const pendingDelete = () =>
    state.requests.find((r) => r.type === 'delete' && r.status === 'pending') ?? null;

  return {
    dataRequests: () => delay(() => state.requests),
    requestExport: () =>
      delay(() => {
        if (
          state.requests.some(
            (r) => r.type === 'export' && (r.status === 'pending' || r.status === 'processing'),
          )
        )
          fail(409, 'DATA_EXPORT_IN_PROGRESS');
        const r: DataRequestView = {
          id: uid(),
          type: 'export',
          status: 'pending',
          createdAt: new Date().toISOString(),
          processedAt: null,
          scheduledFor: null,
          expiresAt: null,
          downloadReady: false,
        };
        state.requests = [r, ...state.requests];
        save();
        return r;
      }),
    exportDownload: (id) =>
      delay(() => {
        const r = state.requests.find((x) => x.id === id) ?? fail(404, 'NOT_FOUND');
        if (!r.downloadReady) fail(410, 'EXPORT_EXPIRED');
        return { url: 'http://localhost:3654/robots.txt', expiresAt: inDays(0.003) };
      }),
    deletionStatus: () =>
      delay(() => ({
        graceDays: state.graceDays,
        pending: pendingDelete(),
        reauthMethods: ['password', 'sms'] as ReauthMethod[],
        reauthFresh: false,
      })),
    requestDeletion: () =>
      delay(() => {
        if (pendingDelete()) fail(409, 'ACCOUNT_DELETION_PENDING');
        const r: DataRequestView = {
          id: uid(),
          type: 'delete',
          status: 'pending',
          createdAt: new Date().toISOString(),
          processedAt: null,
          scheduledFor: inDays(state.graceDays),
          expiresAt: null,
        };
        state.requests = [r, ...state.requests];
        save();
        return r;
      }),
    cancelDeletion: () =>
      delay(() => {
        const r = pendingDelete() ?? fail(404, 'NO_PENDING_DELETION');
        r.status = 'cancelled';
        r.processedAt = new Date().toISOString();
        save();
        return r;
      }),
    stepUp: (input) =>
      delay(() => {
        const v = input.method === 'password' ? input.password : input.code;
        if (input.method === 'password' ? v.length < 6 : v !== '123456')
          fail(400, input.method === 'password' ? 'INVALID_CREDENTIALS' : 'OTP_INVALID');
      }),
    sendStepUpSms: () => delay(() => undefined),
    tickets: () => delay(() => state.tickets.map(({ messages: _m, ...t }) => t)),
    ticket: (id) => delay(() => ticketOf(id)),
    createTicket: (input) =>
      delay(() => {
        const now = new Date().toISOString();
        const t: UserSupportTicketDetail = {
          id: uid(),
          number: 1043 + state.tickets.length,
          subject: input.subject.trim(),
          category: input.category,
          status: 'open',
          createdAt: now,
          updatedAt: now,
          lastMessageAt: now,
          awaitingYou: false,
          messages: [
            {
              id: uid(),
              fromStaff: false,
              body: input.body.trim(),
              attachments: (input.attachmentAssetIds ?? []).map((id) => ({
                id,
                filename: 'file',
                contentType: null,
              })),
              createdAt: now,
            },
          ],
        };
        state.tickets = [t, ...state.tickets];
        save();
        return t;
      }),
    replyTicket: (id, input) =>
      delay(() => {
        const t = ticketOf(id);
        if (t.status === 'closed') fail(409, 'TICKET_CLOSED');
        const now = new Date().toISOString();
        t.messages.push({
          id: uid(),
          fromStaff: false,
          body: input.body.trim(),
          attachments: (input.attachmentAssetIds ?? []).map((aid) => ({
            id: aid,
            filename: 'file',
            contentType: null,
          })),
          createdAt: now,
        });
        Object.assign(t, {
          status: 'pending_staff',
          awaitingYou: false,
          updatedAt: now,
          lastMessageAt: now,
        });
        save();
        return t;
      }),
    resolveTicket: (id) =>
      delay(() => {
        const t = ticketOf(id);
        Object.assign(t, {
          status: 'resolved',
          awaitingYou: false,
          updatedAt: new Date().toISOString(),
        });
        save();
        return t;
      }),
    supportLimits: () =>
      delay(() => ({ ...MOCK_SUPPORT_LIMITS, types: [...MOCK_SUPPORT_LIMITS.types] })),
    // API bilan bir xil kodlar (ATTACHMENT_TYPE_NOT_ALLOWED / ATTACHMENT_TOO_LARGE); yuklash jarayoni bosqichma-bosqich.
    uploadAttachment: async (file, onProgress) => {
      if (!(MOCK_SUPPORT_LIMITS.types as readonly string[]).includes(file.type))
        return delay(() => fail(400, 'ATTACHMENT_TYPE_NOT_ALLOWED'));
      if (file.size > MOCK_SUPPORT_LIMITS.maxBytes)
        return delay(() => fail(400, 'ATTACHMENT_TOO_LARGE'));
      for (const f of [0.25, 0.5, 0.75, 1]) {
        await new Promise((r) => setTimeout(r, latencyMs / 4));
        onProgress?.(f);
      }
      return uid();
    },
    attachmentUrl: () =>
      delay(() => ({ url: 'http://localhost:3654/robots.txt', expiresAt: inDays(0.001) })),
    report: (input) =>
      delay(() => {
        if (!REPORT_REASONS_BY_TARGET[input.targetType].includes(input.reason))
          fail(400, 'VALIDATION_ERROR');
        const key = `${input.targetType}:${input.targetId}`;
        const created = !state.reports.includes(key);
        if (created) state.reports.push(key);
        save();
        return { reportId: uid(), created };
      }),
  };
}
