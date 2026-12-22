import { z } from 'zod';

/**
 * Foydalanuvchi kiritadigan havola (ijtimoiy tarmoq, sayt, reklama manzili): faqat `http(s)://`.
 * `z.string().url()` `javascript:`/`data:` sxemalarini ham qabul qiladi — `href`ga tushsa saqlangan XSS bo'ladi.
 */
export const httpUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((v) => /^https?:\/\//i.test(v), { message: 'http(s) havola bo\'lishi kerak' });
