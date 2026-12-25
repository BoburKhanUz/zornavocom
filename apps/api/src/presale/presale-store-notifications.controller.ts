import { Controller, Headers, HttpCode, Post, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { PRESALE_ERROR_CODES } from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { GuestAllowed, Public, SkipCsrf } from '../common/decorators/auth.decorators';
import { Errors } from '../common/errors/app-exception';
import { clientIp } from '../common/http/request-meta';
import { PresaleStoreRefundsService } from './presale-store-refunds.service';

const appleBody = z.object({ signedPayload: z.string().min(20).max(200_000) });
/** Do'konlar qayta yuborishi mumkin — keng, lekin cheklangan (IP bo'yicha). */
const STORE_LIMIT = { default: { limit: 120, ttl: 60_000 } };

/**
 * Do'kon server-to-server bildirishnomalari (presale qaytarishlari). JWT/CSRF chetlab o'tiladi — himoya do'kon imzosi:
 * - App Store Server Notifications V2: `POST /presales/store/apple/notifications` (App Store Connect → App Information →
 *   App Store Server Notifications, Version 2; Production va Sandbox URL);
 * - Google Play RTDN: `POST /presales/store/google/rtdn` (Pub/Sub push obunasi, "Enable authentication" yoqilgan).
 * docs/PRESALE.md §4.
 */
@ApiExcludeController()
@Public()
@SkipCsrf()
@GuestAllowed()
@Controller('presales/store')
export class PresaleStoreNotificationsController {
  constructor(private readonly refunds: PresaleStoreRefundsService) {}

  @Post('apple/notifications')
  @HttpCode(200)
  @Throttle(STORE_LIMIT)
  async apple(@Req() req: FastifyRequest) {
    const body = appleBody.safeParse(req.body);
    if (!body.success)
      throw Errors.badRequest(
        PRESALE_ERROR_CODES.storeVerificationFailed,
        'signedPayload kutilgan',
        { reason: 'malformed' },
      );
    const r = await this.refunds.handleAppleNotification(body.data.signedPayload, clientIp(req));
    return { ok: true, status: r.status };
  }

  @Post('google/rtdn')
  @HttpCode(200)
  @Throttle(STORE_LIMIT)
  async google(@Req() req: FastifyRequest, @Headers('authorization') authorization?: string) {
    const r = await this.refunds.handleGoogleRtdn(authorization, req.body, clientIp(req));
    return { ok: true, status: r.status };
  }
}
