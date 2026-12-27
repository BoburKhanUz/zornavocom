/**
 * Akkaunt API mock'i (faqat dev/demo build, `NEXT_PUBLIC_USE_MOCKS=true`): maxfiylik so'rovlari, murojaatlar,
 * shikoyatlar. Holat localStorage'da (demo ma'lumot, token emas).
 */
import {
  REPORT_REASONS_BY_TARGET,
  SUPPORT_LIMITS,
  type DataRequestView,
  type ReauthMethod,
  type UserSupportTicketDetail,
} from '@zornavo/shared';
import { ApiError } from '@/lib/api/errors';
import type { AccountApi } from './account-api';

interface MockState {
  requests: DataRequestView[];
  tickets: UserSupportTicketDetail[];
  reports: string[];
  graceDays: number;
}

const KEY = 'zn-mock-account-v1';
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

export function createMockAccountApi(latencyMs = 350): AccountApi {
  let state: MockState = seed();
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (raw) state = { ...state, ...(JSON.parse(raw) as Partial<MockState>) };
  } catch {
    /* buzilgan demo holat — seed */
  }
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* private mode */
    }
  };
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
    throw new ApiError({ statusCode, code, message: code });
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
        return { url: `${location.origin}/robots.txt`, expiresAt: inDays(0.003) };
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
    uploadAttachment: (file) =>
      delay(() => {
        if (!(SUPPORT_LIMITS.attachmentTypes as readonly string[]).includes(file.type))
          fail(400, 'UNSUPPORTED_CONTENT_TYPE');
        if (file.size > SUPPORT_LIMITS.attachmentMaxBytes) fail(400, 'FILE_TOO_LARGE');
        return uid();
      }),
    attachmentUrl: () =>
      delay(() => ({ url: `${location.origin}/robots.txt`, expiresAt: inDays(0.001) })),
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
