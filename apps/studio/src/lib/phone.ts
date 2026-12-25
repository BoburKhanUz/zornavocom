import { z } from 'zod';

/** Foydalanuvchi kiritgan bo'sh joy, qavs va chiziqchalarni olib tashlaydi ("+998 93 555 03 03" → "+998935550303"). */
export const stripPhone = (v: string) => v.replace(/[\s()-]/g, '');

/**
 * Forma maydoni: +998 raqam. Xato matnida ko'rsatilgan "+998 XX XXX XX XX" formati ham qabul qilinadi
 * (avval bo'sh joyli raqam rad etilardi); qiymat API'ga normallashtirilgan holda ketadi.
 */
export const uzPhoneField = (message: string) =>
  z
    .string()
    .transform(stripPhone)
    .pipe(z.string().regex(/^\+998\d{9}$/, message));
