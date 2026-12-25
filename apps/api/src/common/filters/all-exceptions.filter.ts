import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiError } from '@zornavo/shared';
import { AppException } from '../errors/app-exception';
import { reportException } from '../observability/sentry';
import { logSafePath } from '../security/mask.util';

const DEFAULT_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'UNPROCESSABLE_ENTITY',
  429: 'TOO_MANY_REQUESTS',
  503: 'SERVICE_UNAVAILABLE',
};

/**
 * Barcha xatolarni `apiErrorSchema` ko'rinishiga keltiradi.
 * Productionda 5xx xatolar matni va stack trace hech qachon klientga chiqmaydi.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  constructor(private readonly exposeInternalErrors: boolean) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const request = ctx.getRequest<FastifyRequest>();

    let body: ApiError;
    let headers: Record<string, string> | undefined;

    if (exception instanceof AppException) {
      body = {
        statusCode: exception.getStatus(),
        code: exception.code,
        message: exception.message,
      };
      if (exception.details !== undefined) body.details = exception.details;
      headers = exception.headers;
    } else if (exception instanceof ThrottlerException) {
      body = {
        statusCode: 429,
        code: 'TOO_MANY_REQUESTS',
        message: "Juda ko'p so'rov. Biroz kuting",
      };
    } else if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const res = exception.getResponse();
      const message =
        typeof res === 'string'
          ? res
          : Array.isArray((res as { message?: unknown }).message)
            ? (res as { message: string[] }).message.join('; ')
            : String((res as { message?: unknown }).message ?? exception.message);
      body = { statusCode: status, code: DEFAULT_CODES[status] ?? 'ERROR', message };
    } else if (isFastifyError(exception)) {
      const status = exception.statusCode;
      body = {
        statusCode: status,
        code:
          exception.code === 'FST_ERR_CTP_BODY_TOO_LARGE'
            ? 'PAYLOAD_TOO_LARGE'
            : (DEFAULT_CODES[status] ?? 'BAD_REQUEST'),
        message: status >= 500 && !this.exposeInternalErrors ? 'Ichki xatolik' : exception.message,
      };
    } else {
      body = {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        code: 'INTERNAL_ERROR',
        message:
          this.exposeInternalErrors && exception instanceof Error
            ? exception.message
            : 'Ichki xatolik',
      };
    }

    if (body.statusCode >= 500) {
      this.logger.error(
        { err: exception, path: logSafePath(request.url), requestId: request.id },
        'Kutilmagan xato',
      );
      // Faqat 5xx/noma'lum xatolar kuzatuv tizimiga (4xx — klient xatosi, shovqin). So'rov tanasi/sarlavhalar yuborilmaydi.
      reportException(exception, {
        userId: (request as { user?: { id?: unknown } }).user?.id,
        tags: {
          route: request.routeOptions?.url ?? 'unmatched',
          method: request.method,
          status: body.statusCode,
          code: body.code,
        },
        extra: { requestId: request.id },
      });
    }

    if (headers) void reply.headers(headers);
    // Handler oldin boshqa Content-Type qo'ygan bo'lishi mumkin (masalan, /metrics) — xato har doim JSON.
    void reply.status(body.statusCode).type('application/json; charset=utf-8').send(body);
  }
}

function isFastifyError(e: unknown): e is { statusCode: number; code?: string; message: string } {
  return (
    typeof e === 'object' &&
    e !== null &&
    typeof (e as { statusCode?: unknown }).statusCode === 'number' &&
    typeof (e as { message?: unknown }).message === 'string'
  );
}
