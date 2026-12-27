import { apiErrorSchema } from '@zornavo/shared';

/** API xatosi: `{ statusCode, code, message, details? }` (apiErrorSchema). */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static from(status: number, body: unknown): ApiError {
    const parsed = apiErrorSchema.safeParse(body);
    if (parsed.success) {
      const { statusCode, code, message, details } = parsed.data;
      return new ApiError(statusCode, code, message, details);
    }
    return new ApiError(status, status >= 500 ? 'SERVER_ERROR' : 'UNKNOWN_ERROR', `HTTP ${status}`);
  }
}

/** Mashina o'qiydigan kodlar (API bilan kelishilgan). */
export const ERROR_CODES = {
  network: 'NETWORK_ERROR',
  captchaRequired: 'CAPTCHA_REQUIRED',
  otpInvalid: 'OTP_INVALID',
  otpExpired: 'OTP_EXPIRED',
  tooManyRequests: 'TOO_MANY_REQUESTS',
  tokenExpired: 'TOKEN_EXPIRED',
  refreshReused: 'REFRESH_TOKEN_REUSED',
  refreshInvalid: 'REFRESH_TOKEN_INVALID',
  unauthorized: 'UNAUTHORIZED',
  invalidCredentials: 'INVALID_CREDENTIALS',
  notFound: 'NOT_FOUND',
  validation: 'VALIDATION_ERROR',
} as const;

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}
