/**
 * Umumiy validatsiya kodlari (`contracts/validation-codes.ts`) → foydalanuvchi matni (uz-Latn, ru, en).
 * uz-Cyrl — `validation-messages.uz-Cyrl.ts` (uz-Latn'dan generatsiya: `pnpm --filter @zornavo/i18n-tools i18n:gen`).
 * Klientlar bu lug'atni o'z `validationCodes` nomlar maydoniga qo'shadi.
 */
import type { ValidationCode } from '../contracts/validation-codes';
import { isValidationCodeValue } from '../contracts/validation-codes';
import { validationMessagesUzCyrl } from './validation-messages.uz-Cyrl';

/** [uz-Latn, ru, en] */
const T: Record<ValidationCode, readonly [string, string, string]> = {
  PHONE_INVALID: [
    'Telefon raqam +998XXXXXXXXX ko‘rinishida bo‘lishi kerak',
    'Номер телефона должен быть в формате +998XXXXXXXXX',
    'Phone number must look like +998XXXXXXXXX',
  ],
  OTP_CODE_INVALID: [
    'Kod 6 ta raqamdan iborat bo‘lishi kerak',
    'Код должен состоять из 6 цифр',
    'The code must be 6 digits',
  ],
  TOTP_CODE_INVALID: [
    'Authenticator ilovasidagi 6 raqamli kodni kiriting',
    'Введите 6-значный код из приложения-аутентификатора',
    'Enter the 6-digit code from your authenticator app',
  ],
  MFA_CODE_INVALID: [
    '6 raqamli kod yoki zaxira kodni (xxxx-xxxx) kiriting',
    'Введите 6-значный код или резервный код (xxxx-xxxx)',
    'Enter a 6-digit code or a recovery code (xxxx-xxxx)',
  ],
  EMAIL_TOKEN_INVALID: [
    'Havola noto‘g‘ri yoki buzilgan',
    'Ссылка неверна или повреждена',
    'The link is invalid or broken',
  ],
  AT_LEAST_ONE_FIELD: [
    'Kamida bitta maydonni o‘zgartiring',
    'Измените хотя бы одно поле',
    'Change at least one field',
  ],
  USERNAME_TOO_SHORT: [
    'Foydalanuvchi nomi kamida 3 ta belgidan iborat bo‘lsin',
    'Имя пользователя — не короче 3 символов',
    'Username must be at least 3 characters',
  ],
  USERNAME_TOO_LONG: [
    'Foydalanuvchi nomi 30 ta belgidan oshmasin',
    'Имя пользователя — не длиннее 30 символов',
    'Username must be at most 30 characters',
  ],
  USERNAME_INVALID_CHARS: [
    'Faqat lotin harflari, raqamlar, nuqta va pastki chiziq (_) mumkin',
    'Допустимы только латинские буквы, цифры, точка и подчёркивание (_)',
    'Only Latin letters, digits, dots and underscores (_) are allowed',
  ],
  USERNAME_INVALID_EDGES: [
    'Nom harf yoki raqam bilan boshlanib, harf yoki raqam bilan tugashi kerak',
    'Имя должно начинаться и заканчиваться буквой или цифрой',
    'Username must start and end with a letter or digit',
  ],
  USERNAME_CONSECUTIVE_SYMBOLS: [
    'Nuqta va pastki chiziq ketma-ket kelmasin',
    'Точка и подчёркивание не могут идти подряд',
    'Dots and underscores can’t be next to each other',
  ],
  USERNAME_DIGITS_ONLY: [
    'Nom faqat raqamlardan iborat bo‘lmasin',
    'Имя не может состоять только из цифр',
    'Username can’t be digits only',
  ],
};

const pick = (i: 0 | 1 | 2) =>
  Object.fromEntries(Object.entries(T).map(([k, v]) => [k, v[i]])) as Record<
    ValidationCode,
    string
  >;

/** uz-Latn — kirill generatsiyasi uchun asos. */
export const validationMessagesUzLatn: Record<ValidationCode, string> = pick(0);

/** Kod → matn, 4 tilda. Klientlar o'z lug'atining `validationCodes` maydoniga qo'shadi. */
export const VALIDATION_MESSAGES: Record<
  'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en',
  Record<ValidationCode, string>
> = {
  'uz-Latn': validationMessagesUzLatn,
  'uz-Cyrl': validationMessagesUzCyrl as Record<ValidationCode, string>,
  ru: pick(1),
  en: pick(2),
};

/** Kod → joriy tildagi matn; kod umumiy validatsiya kodi bo'lmasa — null. */
export function validationMessage(code: unknown, locale: string): string | null {
  if (!isValidationCodeValue(code)) return null;
  const l = (
    locale in VALIDATION_MESSAGES ? locale : 'uz-Latn'
  ) as keyof typeof VALIDATION_MESSAGES;
  return VALIDATION_MESSAGES[l][code];
}
