import {
  SUPPORT_LIMITS,
  checkSupportAttachment,
  type SupportAttachmentIssue,
  type SupportAttachmentLimits,
} from '@zornavo/shared';
import type { AccountTFn } from './i18n';
import type { PickResult } from './image';

/** API chegaralari kelguncha (yoki xato bo'lsa) — kontraktdagi yuqori chegaralar; server baribir o'zi tekshiradi. */
export const FALLBACK_LIMITS: SupportAttachmentLimits = {
  maxBytes: SUPPORT_LIMITS.attachmentMaxBytes,
  maxCount: SUPPORT_LIMITS.attachmentsMax,
  types: [...SUPPORT_LIMITS.attachmentTypes],
};

/** Fayl formati qisqa nomi (texnik: JPG, PNG, WebP, PDF — tarjima qilinmaydi). */
const MIME_FORMAT: Record<string, string> = {
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'application/pdf': 'PDF',
};
/** Ruxsat etilgan turlar ro'yxati (foydalanuvchiga): "JPG, PNG, PDF". */
export const typesLabel = (types: readonly string[]) =>
  [...new Set(types.map((x) => MIME_FORMAT[x] ?? x))].join(', ');
export const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

/** Tekshiruv natijasi → foydalanuvchi matni (API xato kodlari bilan bir xil holatlar). */
export function attachmentIssueText(
  t: AccountTFn,
  issue: SupportAttachmentIssue,
  limits: SupportAttachmentLimits,
): string {
  if (issue === 'ATTACHMENTS_TOO_MANY') return t('support.attachLimit', { count: limits.maxCount });
  if (issue === 'ATTACHMENT_TOO_LARGE')
    return t('support.attachTooBig', { mb: mb(limits.maxBytes) });
  return t('support.attachBadType', { types: typesLabel(limits.types) });
}

/** Tanlangan fayl chegaralarga mos bo'lsa — null, aks holda xato kodi (rasm tanlagichning o'z tekshiruvi ham hisobga olinadi). */
export function attachmentIssue(
  r: PickResult,
  limits: SupportAttachmentLimits,
  already: number,
): SupportAttachmentIssue | 'skip' | null {
  if (!r.ok)
    return r.reason === 'type'
      ? 'ATTACHMENT_TYPE_NOT_ALLOWED'
      : r.reason === 'size'
        ? 'ATTACHMENT_TOO_LARGE'
        : 'skip';
  return checkSupportAttachment(
    { mimeType: r.file.type, name: r.file.name, sizeBytes: r.file.size },
    limits,
    already,
  );
}
