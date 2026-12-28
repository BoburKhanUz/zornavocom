import { z } from 'zod';

/**
 * Telegram bot orqali kirish va bildirishnomalar.
 * Kirish: `start` → klient `url` ni ochadi (bot, bir martalik belgi bilan) → odam o'z raqamini yuboradi → bot kod
 * beradi → klient `requestId` + kod bilan `verify` qiladi. Kod faqat kirishni boshlagan klientda ishlaydi.
 */
export const TELEGRAM_BOT_ENDPOINTS = {
  start: '/auth/telegram/bot/start',
  verify: '/auth/telegram/bot/verify',
  status: '/me/telegram',
  link: '/me/telegram/link',
} as const;

export const telegramBotStartResultSchema = z.object({
  requestId: z.string().min(20).max(64),
  /** `https://t.me/<bot>?start=<belgi>` */
  url: z.string().url(),
  expiresInSec: z.number().int().positive(),
});
export type TelegramBotStartResult = z.infer<typeof telegramBotStartResultSchema>;

export const telegramBotVerifySchema = z.object({
  requestId: z.string().regex(/^[A-Za-z0-9_-]{20,64}$/),
  code: z.string().regex(/^\d{6}$/),
});
export type TelegramBotVerify = z.infer<typeof telegramBotVerifySchema>;

/** Sozlamalardagi "Telegram bildirishnomalari" holati. */
export const telegramStatusSchema = z.object({
  /** Bot sozlangan va yoqilgan. */
  available: z.boolean(),
  linked: z.boolean(),
  username: z.string().nullable(),
  /** Foydalanuvchi botni bloklagan — xabar bormaydi. */
  blocked: z.boolean(),
});
export type TelegramStatus = z.infer<typeof telegramStatusSchema>;

export const telegramLinkResultSchema = z.object({
  url: z.string().url(),
  expiresInSec: z.number().int().positive(),
});
export type TelegramLinkResult = z.infer<typeof telegramLinkResultSchema>;
