/** O'zbekiston mobil operatorlari kodlari (+998 XX). */
export const UZ_OPERATOR_CODES = [
  '20',
  '33',
  '50',
  '55',
  '61',
  '62',
  '65',
  '66',
  '67',
  '69',
  '70',
  '71',
  '72',
  '73',
  '74',
  '75',
  '76',
  '77',
  '78',
  '79',
  '88',
  '90',
  '91',
  '93',
  '94',
  '95',
  '97',
  '98',
  '99',
];

/** Kiritilgan matndan +998 dan keyingi 9 ta raqamni ajratadi (joylashtirilgan to'liq raqam ham qabul qilinadi). */
export function extractLocalDigits(input: string): string {
  let d = input.replace(/\D/g, '');
  if (d.length > 9 && d.startsWith('998')) d = d.slice(3);
  return d.slice(0, 9);
}

/** "901234567" → "90 123 45 67" (yozish davomida qisman ham formatlaydi). */
export function formatLocalPhone(digits: string): string {
  const d = digits.slice(0, 9);
  const parts = [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean);
  return parts.join(' ');
}

export function toE164(localDigits: string): string {
  return `+998${localDigits}`;
}

export type PhoneValidation = 'ok' | 'incomplete' | 'unknown_operator';

export function validateLocalPhone(digits: string): PhoneValidation {
  if (digits.length < 9) return 'incomplete';
  if (!UZ_OPERATOR_CODES.includes(digits.slice(0, 2))) return 'unknown_operator';
  return 'ok';
}

/** "+998901234567" → "+998 90 123 45 67" */
export function formatE164ForDisplay(phone: string): string {
  return `+998 ${formatLocalPhone(extractLocalDigits(phone))}`;
}

/** OTP qayta yuborish taymeri: qolgan soniyalar. */
export function resendRemaining(sentAt: number, resendAfterSec: number, now: number): number {
  return Math.max(0, Math.ceil((sentAt + resendAfterSec * 1000 - now) / 1000));
}

/** Kiritilgan matndan OTP kodini oladi (SMS'dan avto-to'ldirishda "Kod: 123456" kabi matn kelishi mumkin). */
export function sanitizeOtp(input: string, length = 6): string {
  return input.replace(/\D/g, '').slice(0, length);
}
