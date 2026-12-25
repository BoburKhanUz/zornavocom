import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Mashina o'qiydigan `code` bilan xato. Global filtr uni `{ statusCode, code, message, details? }` ko'rinishiga keltiradi.
 */
export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly headers?: Record<string, string>,
  ) {
    super({ statusCode: status, code, message, details }, status);
  }
}

export const Errors = {
  unauthorized: (message = 'Avtorizatsiya talab qilinadi', code = 'UNAUTHORIZED') =>
    new AppException(HttpStatus.UNAUTHORIZED, code, message),
  forbidden: (message = "Ruxsat yo'q", code = 'FORBIDDEN') =>
    new AppException(HttpStatus.FORBIDDEN, code, message),
  notFound: (message = 'Topilmadi', code = 'NOT_FOUND') =>
    new AppException(HttpStatus.NOT_FOUND, code, message),
  conflict: (code: string, message: string) => new AppException(HttpStatus.CONFLICT, code, message),
  badRequest: (code: string, message: string, details?: unknown) =>
    new AppException(HttpStatus.BAD_REQUEST, code, message, details),
  tooManyRequests: (
    retryAfterSec: number,
    code = 'TOO_MANY_REQUESTS',
    message = "Juda ko'p urinish. Keyinroq qayta urinib ko'ring",
  ) =>
    new AppException(
      HttpStatus.TOO_MANY_REQUESTS,
      code,
      message,
      { retryAfterSec },
      { 'Retry-After': String(retryAfterSec) },
    ),
  serviceUnavailable: (code: string, message: string) =>
    new AppException(HttpStatus.SERVICE_UNAVAILABLE, code, message),
};
