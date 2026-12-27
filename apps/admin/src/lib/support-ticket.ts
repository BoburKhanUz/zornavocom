import type { SupportTicket } from '@zornavo/shared';

/** API `ticketView` admin uchun qo'shimcha maydonlar beradi (raqam, mas'ul ID, ichki izohlar, ilovalar). */
export type TicketMessage = SupportTicket['messages'][number] & {
  id?: string;
  internal?: boolean;
  attachments?: string[];
};
export type TicketRow = Omit<SupportTicket, 'messages'> & {
  number?: number | null;
  assigneeId?: string | null;
  messages: TicketMessage[];
};

/** API `attachmentUploadSchema` bilan bir xil: rasm yoki PDF, 10 MB gacha; javobga 10 tagacha. */
export const ATTACHMENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;
export const ATTACHMENT_ACCEPT = ATTACHMENT_TYPES.join(',');
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10;

export function attachmentError(file: {
  type: string;
  size: number;
}): 'fileType' | 'fileSize' | null {
  if (!(ATTACHMENT_TYPES as readonly string[]).includes(file.type)) return 'fileType';
  if (file.size <= 0 || file.size > ATTACHMENT_MAX_BYTES) return 'fileSize';
  return null;
}

/** Murojaat yorlig'i: tartib raqami bo'lsa `#1024`, aks holda ID oxiri. */
export function ticketLabel(t: { id: string; number?: number | null }): string {
  return typeof t.number === 'number' ? `#${t.number}` : `#${t.id.slice(-6)}`;
}
