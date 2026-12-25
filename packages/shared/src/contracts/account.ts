import { z } from 'zod';
import { REPORT_REASONS, REPORT_STATUSES, TICKET_STATUSES } from '../domain-enums';
import { dataRequestSchema } from './listener';

/**
 * Tinglovchi akkaunti: maxfiylik (eksportni yuklab olish, o'chirish holati), qo'llab-quvvatlash murojaatlari
 * va kontent ustidan shikoyat. Web, mobil va API shu sxemalardan foydalanadi.
 */

const uuid = z.string().uuid();
const iso = z.string();

// =====================================================================
// Maxfiylik
// =====================================================================

/** `GET /me/data-requests/:id/download` — qisqa muddatli imzolangan havola (attachment). */
export const dataExportDownloadSchema = z.object({ url: z.string().url(), expiresAt: iso });
export type DataExportDownload = z.infer<typeof dataExportDownloadSchema>;

/**
 * Qayta tasdiqlash usullari (akkauntni o'chirishdan oldin):
 * - `password` — email + parol bog'langan; `sms` — telefon bog'langan (`POST /auth/step-up/sms` + kod);
 * - `totp` — 2FA yoqilgan (faqat shu usul: autentifikator kodi yoki bir martalik zaxira kod);
 * - `relogin` — parol ham telefon ham yo'q (faqat Google/Apple/Telegram): chiqib qayta kirgandan keyin
 *   `account_deletion_relogin_minutes` ichida tasdiqlanadi.
 */
export const REAUTH_METHODS = ['password', 'sms', 'totp', 'relogin'] as const;
export type ReauthMethod = (typeof REAUTH_METHODS)[number];

/** `GET /me/account-deletion` — o'chirish oqimi uchun kerakli hamma narsa bitta so'rovda. */
export const accountDeletionStatusSchema = z.object({
  /** `account_deletion_grace_days` (settings) — shu muddatda bekor qilish mumkin. */
  graceDays: z.number().int().min(0),
  /** Kutilayotgan o'chirish so'rovi (bo'lsa: `scheduledFor` — bajariladigan vaqt). */
  pending: dataRequestSchema.nullable(),
  reauthMethods: z.array(z.enum(REAUTH_METHODS)),
  /** Sessiya yaqinda qayta tasdiqlangan — kod so'ramasdan yuborish mumkin. */
  reauthFresh: z.boolean(),
});
export type AccountDeletionStatus = z.infer<typeof accountDeletionStatusSchema>;

// =====================================================================
// Qo'llab-quvvatlash (tinglovchi tomoni)
// =====================================================================

/** Tinglovchi tanlay oladigan toifalar (`artist`/`label` — studiyadan). */
export const USER_TICKET_CATEGORIES = [
  'account',
  'payment',
  'subscription',
  'content',
  'copyright',
  'technical',
  'other',
] as const;
export type UserTicketCategory = (typeof USER_TICKET_CATEGORIES)[number];

/** Ilova cheklovlari (API ham shu qiymatlar bilan tekshiradi). */
export const SUPPORT_LIMITS = {
  subjectMax: 200,
  bodyMin: 10,
  bodyMax: 5000,
  attachmentsMax: 5,
  attachmentMaxBytes: 10 * 1024 * 1024,
  attachmentTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
} as const;

const ticketBody = z.string().trim().min(SUPPORT_LIMITS.bodyMin).max(SUPPORT_LIMITS.bodyMax);
const attachmentIds = z.array(uuid).max(SUPPORT_LIMITS.attachmentsMax).default([]);

export const createSupportTicketSchema = z.object({
  subject: z.string().trim().min(3).max(SUPPORT_LIMITS.subjectMax),
  category: z.enum(USER_TICKET_CATEGORIES),
  body: ticketBody,
  /** Bog'liq obyekt (masalan to'lov yoki trek). */
  relatedType: z.enum(['payment', 'subscription', 'track', 'album', 'playlist']).optional(),
  relatedId: uuid.optional(),
  attachmentAssetIds: attachmentIds,
});
export type CreateSupportTicket = z.input<typeof createSupportTicketSchema>;

export const supportReplySchema = z.object({ body: ticketBody, attachmentAssetIds: attachmentIds });
export type SupportReply = z.input<typeof supportReplySchema>;

/** `POST /support/attachments` — maxfiy bucketga imzolangan PUT (javob: `uploadTicketSchema`). */
export const supportAttachmentUploadSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  contentType: z.enum(SUPPORT_LIMITS.attachmentTypes),
  sizeBytes: z.number().int().positive().max(SUPPORT_LIMITS.attachmentMaxBytes),
});
export type SupportAttachmentUpload = z.infer<typeof supportAttachmentUploadSchema>;

export const supportAttachmentSchema = z.object({
  id: uuid,
  filename: z.string(),
  contentType: z.string().nullable(),
});

export const supportMessageSchema = z.object({
  id: uuid,
  /** Xodim javobi (ichki izohlar foydalanuvchiga hech qachon ko'rsatilmaydi). */
  fromStaff: z.boolean(),
  body: z.string(),
  attachments: z.array(supportAttachmentSchema),
  createdAt: iso,
});
export type SupportMessage = z.infer<typeof supportMessageSchema>;

export const userSupportTicketSchema = z.object({
  id: uuid,
  /** Ko'rsatiladigan raqam: `Z-000123`. */
  number: z.number().int(),
  subject: z.string(),
  category: z.string(),
  /** `pending_user` — javobingiz kutilmoqda; `pending_staff`/`open` — jamoa ko'rib chiqmoqda. */
  status: z.enum(TICKET_STATUSES),
  createdAt: iso,
  updatedAt: iso,
  lastMessageAt: iso.nullable(),
  /** O'qilmagan xodim javobi bormi (oxirgi xabar xodimdan). */
  awaitingYou: z.boolean(),
});
export type UserSupportTicket = z.infer<typeof userSupportTicketSchema>;

export const userSupportTicketDetailSchema = userSupportTicketSchema.extend({
  messages: z.array(supportMessageSchema),
});
export type UserSupportTicketDetail = z.infer<typeof userSupportTicketDetailSchema>;

export const userSupportTicketListSchema = z.object({ items: z.array(userSupportTicketSchema) });
export type UserSupportTicketList = z.infer<typeof userSupportTicketListSchema>;

export const formatTicketNumber = (n: number): string => `Z-${String(n).padStart(6, '0')}`;

// =====================================================================
// Shikoyatlar (foydalanuvchi belgilari)
// =====================================================================

export const REPORTABLE_TARGETS = [
  'track',
  'album',
  'playlist',
  'artist',
  'user',
  'comment',
] as const;
export type ReportableTarget = (typeof REPORTABLE_TARGETS)[number];

/** Nishon turiga mos sabablar (UI shu ro'yxatni ko'rsatadi; API ham tekshiradi). */
export const REPORT_REASONS_BY_TARGET: Record<
  ReportableTarget,
  readonly (typeof REPORT_REASONS)[number][]
> = {
  track: [
    'copyright',
    'explicit_unmarked',
    'wrong_metadata',
    'poor_quality',
    'hate',
    'violence',
    'sexual',
    'other',
  ],
  album: ['copyright', 'explicit_unmarked', 'wrong_metadata', 'poor_quality', 'other'],
  playlist: ['spam', 'abuse', 'hate', 'sexual', 'copyright', 'other'],
  artist: ['impersonation', 'copyright', 'wrong_metadata', 'hate', 'other'],
  user: ['impersonation', 'spam', 'abuse', 'hate', 'sexual', 'other'],
  comment: ['spam', 'abuse', 'hate', 'sexual', 'violence', 'other'],
};

export const createReportSchema = z
  .object({
    targetType: z.enum(REPORTABLE_TARGETS),
    targetId: uuid,
    reason: z.enum(REPORT_REASONS),
    details: z.string().trim().max(2000).optional(),
  })
  .refine((v) => REPORT_REASONS_BY_TARGET[v.targetType].includes(v.reason), {
    message: 'Bu nishon uchun sabab mos emas',
    path: ['reason'],
  });
export type CreateReport = z.infer<typeof createReportSchema>;

/** `created: false` — shu foydalanuvchining ochiq shikoyati allaqachon bor (takroran yaratilmaydi). */
export const reportResultSchema = z.object({ reportId: uuid, created: z.boolean() });
export type ReportResult = z.infer<typeof reportResultSchema>;

// ---------- Admin: shikoyatlar sahifasi ----------

export const adminReportTargetSchema = z.object({
  /** Ko'rsatish uchun (oddiy matn, UI'da textContent). */
  title: z.string(),
  subtitle: z.string().nullable(),
  /** Kontent hozir ko'rinadimi (yashirilgan/o'chirilgan bo'lsa false). */
  visible: z.boolean(),
  /** Izoh/pleylist matni yoki tavsifi (qisqartirilgan). */
  excerpt: z.string().nullable(),
  ownerUserId: uuid.nullable(),
});

export const adminReportSchema = z.object({
  id: uuid,
  targetType: z.string(),
  targetId: uuid,
  reason: z.enum(REPORT_REASONS),
  details: z.string().nullable(),
  reporter: z.string(),
  status: z.enum(REPORT_STATUSES),
  createdAt: iso,
  handledAt: iso.nullable(),
  resolutionNote: z.string().nullable(),
  /** Shu nishonga kelgan ochiq shikoyatlar soni. */
  openCount: z.number().int(),
  target: adminReportTargetSchema.nullable(),
  /** Eski klient uchun (izoh shikoyatlari). */
  comment: z
    .object({ body: z.string(), status: z.string(), authorId: z.string(), author: z.string() })
    .nullable(),
});
export type AdminReport = z.infer<typeof adminReportSchema>;

/**
 * Admin qarori:
 * - `remove_content` — izohni olib tashlash / pleylistni yopish (yashirish) — shu nishondagi barcha ochiq shikoyatlar yopiladi;
 * - `resolve` — boshqa joyda chora ko'rildi (moderatsiya, takedown) — izoh bilan;
 * - `dismiss` — asossiz.
 */
export const ADMIN_REPORT_DECISIONS = ['remove_content', 'resolve', 'dismiss'] as const;
export const REMOVABLE_REPORT_TARGETS = ['comment', 'playlist'] as const;
