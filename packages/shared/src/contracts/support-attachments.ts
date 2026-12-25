/**
 * Qo'llab-quvvatlash murojaati ilovalari: chegaralar `settings.support_attachment_limits` dan (API `GET /support/limits`).
 * Klientlar (web, mobil) fayl tanlashda shu qiymatlarni ishlatadi; API ham xuddi shu qiymatlar bilan tekshiradi,
 * yuklash tugagach esa faylning HAQIQIY turini (magic bytes: PDF, PNG, JPEG, WebP) aniqlaydi.
 * Yuqori chegaralar (`SUPPORT_LIMITS`, account.ts) — sozlama ulardan oshmaydi.
 */
import { z } from 'zod';
import { SUPPORT_LIMITS } from './account';

export const supportAttachmentLimitsSchema = z.object({
  maxBytes: z.number().int().positive().max(SUPPORT_LIMITS.attachmentMaxBytes),
  maxCount: z.number().int().min(0).max(SUPPORT_LIMITS.attachmentsMax),
  types: z.array(z.enum(SUPPORT_LIMITS.attachmentTypes)).min(1),
});
export type SupportAttachmentLimits = z.infer<typeof supportAttachmentLimitsSchema>;

export const SUPPORT_ATTACHMENT_ENDPOINTS = { limits: '/support/limits' } as const;

/** Klient tekshiruvi natijasi (API xato kodlari bilan bir xil). */
export type SupportAttachmentIssue =
  'ATTACHMENT_TYPE_NOT_ALLOWED' | 'ATTACHMENT_TOO_LARGE' | 'ATTACHMENTS_TOO_MANY';

/** Fayl kengaytmasidan MIME (ba'zi Android hujjat tanlagichlari `application/octet-stream` qaytaradi). */
export function supportMimeFromName(name: string): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  return ext === 'pdf'
    ? 'application/pdf'
    : ext === 'png'
      ? 'image/png'
      : ext === 'jpg' || ext === 'jpeg'
        ? 'image/jpeg'
        : ext === 'webp'
          ? 'image/webp'
          : null;
}

/** Tanlangan faylni chegaralar bilan solishtirish (`already` — allaqachon biriktirilganlar soni). */
export function checkSupportAttachment(
  file: { mimeType?: string | null; name: string; sizeBytes?: number | null },
  limits: SupportAttachmentLimits,
  already = 0,
): SupportAttachmentIssue | null {
  if (already >= limits.maxCount) return 'ATTACHMENTS_TOO_MANY';
  const declared =
    file.mimeType && file.mimeType !== 'application/octet-stream'
      ? file.mimeType.toLowerCase()
      : null;
  const mime = declared ?? supportMimeFromName(file.name);
  if (!mime || !(limits.types as readonly string[]).includes(mime))
    return 'ATTACHMENT_TYPE_NOT_ALLOWED';
  if (file.sizeBytes != null && file.sizeBytes > limits.maxBytes) return 'ATTACHMENT_TOO_LARGE';
  return null;
}
