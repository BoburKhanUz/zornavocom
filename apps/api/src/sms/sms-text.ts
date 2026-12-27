import { LOCALES, type Locale } from '@zornavo/shared';

/**
 * SMS matni kodlashi va segmentlar (narx) hisobi.
 *
 * Operator SMS uchun emas, SEGMENT uchun pul oladi (OnlineGroup hujjati, "Matn uzunligi va narx"):
 *  - GSM-7: matnning hamma belgisi GSM alifbosida bo'lsa — 160 belgi / bo'lingan holda 153;
 *    `^ { } [ ] ~ \ | €` (kengaytma jadvali) ikki slot egallaydi.
 *  - UCS-2: bittagina "begona" belgi bo'lsa — 70 / 67 (UTF-16 birliklari; emoji 2 slot).
 * O'zbek tipografik apostroflari (ʻ U+02BB, ʼ U+02BC, ‘ U+2018, ’ U+2019) va kirill harflari
 * butun xabarni UCS-2 ga o'tkazadi → narx 3 baravargacha oshadi. Shuning uchun shablonlarda faqat ASCII `'`.
 */

const GSM7_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
/** Kengaytma jadvali — ESC + belgi, ya'ni 2 septet. */
const GSM7_EXTENDED = '\f^{}\\[~]|€';

const BASIC = new Set(GSM7_BASIC);
const EXTENDED = new Set(GSM7_EXTENDED);

/**
 * O'zbekcha apostrof o'rnini bosuvchi belgilar → ASCII `'` (U+0027).
 * Hujjatdagi to'rttasi + amalda ko'p uchraydigan ` (U+0060) va ´ (U+00B4) — ular ham GSM-7 da yo'q.
 */
const APOSTROPHE_RE = /[\u02BB\u02BC\u2018\u2019\u0060\u00B4]/g;

export type SmsEncoding = 'GSM-7' | 'UCS-2';

export interface SmsSegmentInfo {
  encoding: SmsEncoding;
  /** GSM-7 da septetlar, UCS-2 da UTF-16 birliklari. */
  units: number;
  segments: number;
  /** Bitta segmentga sig'adigan maksimal birlik (160/70). */
  singleLimit: number;
  /** Bo'lingan holda har segment sig'imi (153/67). */
  multipartLimit: number;
}

export function normalizeApostrophes(text: string): string {
  return text.replace(APOSTROPHE_RE, "'");
}

export function isGsm7(text: string): boolean {
  for (const ch of text) if (!BASIC.has(ch) && !EXTENDED.has(ch)) return false;
  return true;
}

export function detectEncoding(text: string): SmsEncoding {
  return isGsm7(text) ? 'GSM-7' : 'UCS-2';
}

/** Segmentlar soni. Ko'p qismli xabarda ESC-juftlik yoki surrogat juftlik ikki segmentga bo'linmaydi. */
export function countSegments(text: string): SmsSegmentInfo {
  if (text.length === 0)
    return { encoding: 'GSM-7', units: 0, segments: 0, singleLimit: 160, multipartLimit: 153 };
  const gsm = isGsm7(text);
  const singleLimit = gsm ? 160 : 70;
  const multipartLimit = gsm ? 153 : 67;
  const widths: number[] = [];
  for (const ch of text) widths.push(gsm ? (EXTENDED.has(ch) ? 2 : 1) : ch.length);
  const units = widths.reduce((a, b) => a + b, 0);
  if (units <= singleLimit)
    return { encoding: gsm ? 'GSM-7' : 'UCS-2', units, segments: 1, singleLimit, multipartLimit };
  let segments = 1;
  let used = 0;
  for (const w of widths) {
    if (used + w > multipartLimit) {
      segments += 1;
      used = 0;
    }
    used += w;
  }
  return { encoding: gsm ? 'GSM-7' : 'UCS-2', units, segments, singleLimit, multipartLimit };
}

/** Matn siyosati (`sms_text_policy` sozlamasi). */
export interface SmsTextPolicy {
  /** Barcha chiquvchi matnlarda o'zbek apostroflarini ASCII `'` ga almashtirish (GSM-7 uchun). */
  normalizeApostrophes: boolean;
  /** OTP matni kirill lokallar (uz-Cyrl, ru) uchun ham lotincha yuboriladi (arzon, GSM-7). */
  forceLatinOtp: boolean;
}

export const DEFAULT_SMS_TEXT_POLICY: SmsTextPolicy = {
  normalizeApostrophes: true,
  forceLatinOtp: true,
};

/** Chiquvchi matnga siyosatni qo'llaydi. */
export function prepareSmsText(text: string, policy: SmsTextPolicy): string {
  return policy.normalizeApostrophes ? normalizeApostrophes(text) : text;
}

/**
 * SMS'dagi brend nomi. Ko'rinadigan nom "ZoʻrNavo" (ʻ U+02BB), lekin ʻ GSM-7 alifbosida yo'q — bitta shu belgi
 * butun xabarni UCS-2 ga o'tkazadi (70 belgi/segment, narx ~2 baravar). Shuning uchun SMS'da ASCII `'` bilan.
 */
export const SMS_BRAND = "Zo'rNavo";

/**
 * OTP shablonlari. Lotin variantlari — sof ASCII (GSM-7), bitta segment (< 70 belgi).
 * Kirill variantlari faqat `forceLatinOtp = false` bo'lsa ishlatiladi (UCS-2, baribir < 70 belgi → 1 segment).
 * SMS matni klient i18n kataloglaridan tashqarida: API tomonida (provayderga yuboriladigan matn), 4 til.
 */
const OTP_TEMPLATES: Record<
  Locale,
  { latin: (code: string) => string; native: (code: string) => string }
> = {
  'uz-Latn': {
    latin: (c) => `${SMS_BRAND} tasdiqlash kodi: ${c}. Kodni hech kimga bermang.`,
    native: (c) => `${SMS_BRAND} tasdiqlash kodi: ${c}. Kodni hech kimga bermang.`,
  },
  'uz-Cyrl': {
    latin: (c) => `${SMS_BRAND} tasdiqlash kodi: ${c}. Kodni hech kimga bermang.`,
    native: (c) => `${SMS_BRAND} тасдиқлаш коди: ${c}. Кодни ҳеч кимга берманг.`,
  },
  ru: {
    latin: (c) => `Kod ${SMS_BRAND}: ${c}. Nikomu ne soobshchayte ego.`,
    native: (c) => `Код ${SMS_BRAND}: ${c}. Никому не сообщайте его.`,
  },
  en: {
    latin: (c) => `${SMS_BRAND} verification code: ${c}. Do not share it.`,
    native: (c) => `${SMS_BRAND} verification code: ${c}. Do not share it.`,
  },
};

export function resolveSmsLocale(locale: string | null | undefined): Locale {
  return (LOCALES as readonly string[]).includes(locale ?? '') ? (locale as Locale) : 'uz-Latn';
}

/** OTP SMS matni. `code` faqat raqamlardan iborat bo'lishi kerak. */
export function otpSmsText(
  code: string,
  locale: string | null | undefined,
  policy: Pick<SmsTextPolicy, 'forceLatinOtp'> = DEFAULT_SMS_TEXT_POLICY,
): string {
  if (!/^\d{4,8}$/.test(code)) throw new Error("OTP kodi 4–8 ta raqam bo'lishi kerak");
  const t = OTP_TEMPLATES[resolveSmsLocale(locale)];
  return policy.forceLatinOtp ? t.latin(code) : t.native(code);
}
