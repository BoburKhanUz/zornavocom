import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { FastifyRequest } from 'fastify';
import { clientIp } from '../http/request-meta';

/** Global cheklov kaliti — haqiqiy klient IP (CF-Connecting-IP, faqat ishonchli proksi ortida). */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    return clientIp(req as unknown as FastifyRequest) ?? 'unknown';
  }
}
