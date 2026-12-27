import { apiErrorSchema, type ApiError as ApiErrorShape } from '@zornavo/shared';

/** API xatosi: { statusCode, code, message, details? } */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(shape: ApiErrorShape) {
    super(shape.message);
    this.name = 'ApiError';
    this.statusCode = shape.statusCode;
    this.code = shape.code;
    this.details = shape.details;
  }

  static from(body: unknown, statusCode: number): ApiError {
    const parsed = apiErrorSchema.safeParse(body);
    if (parsed.success) return new ApiError(parsed.data);
    return new ApiError({
      statusCode,
      code: statusCode >= 500 ? 'SERVER_ERROR' : 'UNKNOWN',
      message: 'Request failed',
    });
  }
}

/** Tez-tez ishlatiladigan xato kodlari (API bilan kelishilgan). */
export const ERROR_CODES = {
  unauthorized: 'UNAUTHORIZED',
  captchaRequired: 'CAPTCHA_REQUIRED',
  otpInvalid: 'OTP_INVALID',
  otpExpired: 'OTP_EXPIRED',
  tooManyRequests: 'TOO_MANY_REQUESTS',
  invalidCredentials: 'INVALID_CREDENTIALS',
  /** Eski API; yangi API email bandligini oshkor qilmaydi (register doim 202). Mock qatlam uchun qoldi. */
  emailTaken: 'EMAIL_TAKEN',
  /** Klient kodi: ro'yxat qabul qilindi, lekin avtomatik kirish bo'lmadi (emailni tekshiring / kiring). */
  registrationAccepted: 'REGISTRATION_ACCEPTED',
  /** Email+parol to'g'ri, lekin email tasdiqlanmagan. */
  emailNotVerified: 'EMAIL_NOT_VERIFIED',
  /** Google/Apple emaili mavjud akkauntga tegishli — avval o'sha usul bilan kirib, Sozlamalarda bog'lash. */
  accountExists: 'ACCOUNT_EXISTS',
  invalidEmailToken: 'INVALID_EMAIL_TOKEN',
  stepUpRequired: 'STEP_UP_REQUIRED',
  notFound: 'NOT_FOUND',
  network: 'NETWORK_ERROR',
  invalidResponse: 'INVALID_RESPONSE',
} as const;

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;
