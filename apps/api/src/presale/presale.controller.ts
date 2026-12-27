import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  presaleAppleVerifySchema,
  presaleCardSchema,
  presaleCheckoutRequestSchema,
  presaleCheckoutResponseSchema,
  presaleGoogleVerifySchema,
  presalePlatformQuerySchema,
  presalePreviewGrantSchema,
  presalePublicConfigSchema,
  presalePublicViewSchema,
  presalePurchaseStatusSchema,
  presaleReminderSchema,
  presaleTracksSchema,
  supporterBadgesSchema,
  type PresaleAppleVerify,
  type PresaleCheckoutRequest,
  type PresaleGoogleVerify,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentUser, Public } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { PresaleCheckoutService } from './presale-checkout.service';
import { PresalePreviewService } from './presale-preview.service';
import { PresaleStoreService } from './presale-store.service';
import { PresaleService } from './presale.service';

const uuidPipe = () => new ParseUUIDPipe();
const localeOf = (h?: string) => {
  const v = (h ?? '').toLowerCase();
  if (v.startsWith('uz-cyrl')) return 'uz-Cyrl';
  if (v.startsWith('ru')) return 'ru';
  if (v.startsWith('en')) return 'en';
  return 'uz-Latn';
};
const STRICT = { default: { limit: 10, ttl: 60_000 } };
const badgeQuery = z.object({
  albumId: z.string().uuid().optional(),
  trackId: z.string().uuid().optional(),
});

/**
 * Tinglovchi: "Erta tinglash" sahifasi, preview, checkout (mahalliy provayderlar), do'kon xaridini tasdiqlash,
 * "eslatish", "Premyeralar" va qo'llab-quvvatlovchi nishonlari. Egalik — faqat `user.id` bo'yicha.
 */
@ApiTags('presale')
@ApiBearerAuth()
@Controller()
export class PresaleController {
  constructor(
    private readonly presales: PresaleService,
    private readonly checkoutSvc: PresaleCheckoutService,
    private readonly store: PresaleStoreService,
    private readonly preview: PresalePreviewService,
  ) {}

  @Public()
  @Get('presales/config')
  @ApiZodResponse(presalePublicConfigSchema)
  config() {
    return this.presales.publicConfig();
  }

  @Public()
  @Get('presales/premieres')
  @ApiZodResponse(z.object({ items: z.array(presaleCardSchema) }))
  async premieres() {
    return { items: await this.presales.premieres() };
  }

  @Public()
  @Get('presales/by-album/:albumId')
  @ApiZodResponse(z.object({ id: z.string().uuid().nullable() }))
  async byAlbum(@Param('albumId', uuidPipe()) albumId: string) {
    return { id: (await this.presales.idForAlbum(albumId))?.id ?? null };
  }

  @Public()
  @Get('presales/:id')
  @ApiZodQuery(presalePlatformQuerySchema)
  @ApiZodResponse(presalePublicViewSchema)
  view(
    @CurrentUser() user: AuthUser | undefined,
    @Param('id', uuidPipe()) id: string,
    @ZodQuery(presalePlatformQuerySchema) q: z.infer<typeof presalePlatformQuerySchema>,
  ) {
    return this.presales.publicView(id, user?.id ?? null, q.platform);
  }

  /** 30 soniyalik shifrlangan HLS preview (alohida rendition) va kalit tokeni. */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('presales/:id/preview')
  @HttpCode(200)
  @ApiZodResponse(presalePreviewGrantSchema)
  previewGrant(
    @CurrentUser() user: AuthUser | undefined,
    @Param('id', uuidPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    const m = requestMeta(req);
    return this.preview.grant(user, id, {
      deviceInstallId: m.deviceInstallId,
      ip: m.ip,
      userAgent: m.userAgent,
    });
  }

  /** Relizning treklari: premyeradan oldin faqat xaridor/jamoa/Premium erta kirish (aks holda 403). */
  @Public()
  @Get('presales/:id/tracks')
  @ApiZodResponse(presaleTracksSchema)
  async tracks(@CurrentUser() user: AuthUser | undefined, @Param('id', uuidPipe()) id: string) {
    return { items: await this.presales.tracksFor(id, user?.id ?? null) };
  }

  @Post('presales/:id/checkout')
  @HttpCode(200)
  @Throttle(STRICT)
  @ApiZodBody(presaleCheckoutRequestSchema)
  @ApiZodResponse(presaleCheckoutResponseSchema)
  checkout(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(presaleCheckoutRequestSchema) body: PresaleCheckoutRequest,
    @Req() req: FastifyRequest,
    @Headers('accept-language') lang?: string,
  ) {
    const m = requestMeta(req);
    return this.checkoutSvc.checkout(user.id, id, body, {
      locale: localeOf(lang),
      ip: m.ip,
      deviceInstallId: m.deviceInstallId,
    });
  }

  @Get('presales/purchases/:purchaseId')
  @ApiZodResponse(presalePurchaseStatusSchema)
  purchase(@CurrentUser() user: AuthUser, @Param('purchaseId', uuidPipe()) purchaseId: string) {
    return this.checkoutSvc.purchaseStatus(user.id, purchaseId);
  }

  @Post('presales/:id/store/apple')
  @HttpCode(200)
  @Throttle(STRICT)
  @ApiZodBody(presaleAppleVerifySchema)
  @ApiZodResponse(presalePurchaseStatusSchema)
  apple(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(presaleAppleVerifySchema) body: PresaleAppleVerify,
    @Req() req: FastifyRequest,
  ) {
    const m = requestMeta(req);
    return this.store.verifyApple(user.id, id, body.signedTransaction, {
      locale: 'uz-Latn',
      ip: m.ip,
      deviceInstallId: m.deviceInstallId,
    });
  }

  @Post('presales/:id/store/google')
  @HttpCode(200)
  @Throttle(STRICT)
  @ApiZodBody(presaleGoogleVerifySchema)
  @ApiZodResponse(presalePurchaseStatusSchema)
  google(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(presaleGoogleVerifySchema) body: PresaleGoogleVerify,
    @Req() req: FastifyRequest,
  ) {
    const m = requestMeta(req);
    return this.store.verifyGoogle(user.id, id, body.productId, body.purchaseToken, {
      locale: 'uz-Latn',
      ip: m.ip,
      deviceInstallId: m.deviceInstallId,
    });
  }

  @Post('presales/:id/remind')
  @HttpCode(200)
  @ApiZodResponse(presaleReminderSchema)
  remind(@CurrentUser() user: AuthUser, @Param('id', uuidPipe()) id: string) {
    return this.presales.remind(user.id, id, true);
  }

  @Delete('presales/:id/remind')
  @ApiZodResponse(presaleReminderSchema)
  unremind(@CurrentUser() user: AuthUser, @Param('id', uuidPipe()) id: string) {
    return this.presales.remind(user.id, id, false);
  }

  @Get('me/supporter-badges')
  @ApiZodQuery(badgeQuery)
  @ApiZodResponse(supporterBadgesSchema)
  async myBadges(
    @CurrentUser() user: AuthUser,
    @ZodQuery(badgeQuery) q: z.infer<typeof badgeQuery>,
  ) {
    return { items: await this.presales.badges(user.id, q) };
  }

  @Public()
  @Get('users/:userId/supporter-badges')
  @ApiZodResponse(supporterBadgesSchema)
  async userBadges(@Param('userId', uuidPipe()) userId: string) {
    return { items: await this.presales.publicBadges(userId) };
  }
}
