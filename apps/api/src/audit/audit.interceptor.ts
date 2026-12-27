import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { Observable, tap } from 'rxjs';
import type { AuthUser } from '../common/security/auth-user';
import { requestMeta } from '../common/http/request-meta';
import { AUDIT_KEY, type AuditOptions } from './audit.decorator';
import { AuditService } from './audit.service';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const opts = this.reflector.getAllAndOverride<AuditOptions | undefined>(AUDIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!opts) return next.handle();
    const req = context
      .switchToHttp()
      .getRequest<FastifyRequest & { user?: AuthUser; params?: Record<string, string> }>();
    const meta = requestMeta(req);
    return next.handle().pipe(
      tap((result) => {
        void this.audit.log({
          actorUserId: req.user?.id,
          action: opts.action,
          entityType: opts.entityType,
          entityId: opts.entityIdParam ? req.params?.[opts.entityIdParam] : undefined,
          after: sanitize(req.body),
          meta: {
            method: req.method,
            path: req.routeOptions?.url,
            resultId: (result as { id?: string } | undefined)?.id,
          },
          ip: meta.ip,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        });
      }),
    );
  }
}

const SECRET_KEYS = /pass|token|secret|code|otp|card|account/i;
function sanitize(body: unknown): unknown {
  if (!body || typeof body !== 'object') return body;
  return Object.fromEntries(
    Object.entries(body as Record<string, unknown>).map(([k, v]) => [
      k,
      SECRET_KEYS.test(k) ? '[REDACTED]' : v,
    ]),
  );
}
