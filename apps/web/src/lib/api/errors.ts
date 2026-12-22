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
  emailTaken: 'EMAIL_TAKEN',
  notFound: 'NOT_FOUND',
  network: 'NETWORK_ERROR',
  invalidResponse: 'INVALID_RESPONSE',
} as const;

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;
