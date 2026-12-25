import { Controller, Get, Header, HttpCode, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  legalAcceptanceStatusSchema,
  legalAcceptSchema,
  legalDocumentQuerySchema,
  legalDocumentSchema,
  legalSlugSchema,
  legalUpdatesSchema,
  type LegalAccept,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { CurrentUser, GuestAllowed, Public } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import { Errors } from '../common/errors/app-exception';
import { requestMeta } from '../common/http/request-meta';
import type { AuthUser } from '../common/security/auth-user';
import { LegalAcceptanceService } from './legal-acceptance.service';
import { localeFromHeader } from './legal-text';
import { LegalService } from './legal.service';

type Q = z.infer<typeof legalDocumentQuerySchema>;
const header = (req: FastifyRequest) =>
  typeof req.headers['accept-language'] === 'string' ? req.headers['accept-language'] : undefined;

/** Ommaviy huquqiy hujjatlar (web /terms, /privacy ...; mobil "Huquqiy"), kutilayotgan o'zgarishlar va qabul qilish. */
@ApiTags('legal')
@GuestAllowed()
@Controller('legal')
export class LegalController {
  constructor(
    private readonly legal: LegalService,
    private readonly acceptance: LegalAcceptanceService,
  ) {}

  /** Kuchdagi versiya (Markdown). `?locale=` bo'lmasa Accept-Language. */
  @Public()
  @Get('documents/:slug')
  @Header('Cache-Control', 'public, max-age=60, stale-while-revalidate=300')
  @ApiZodQuery(legalDocumentQuerySchema)
  @ApiZodResponse(legalDocumentSchema)
  document(
    @Param('slug') slug: string,
    @ZodQuery(legalDocumentQuerySchema) q: Q,
    @Req() req: FastifyRequest,
  ) {
    const parsed = legalSlugSchema.safeParse(slug);
    if (!parsed.success) throw Errors.notFound('Hujjat topilmadi', 'LEGAL_DOCUMENT_NOT_FOUND');
    return this.legal.document(parsed.data, q.locale ?? localeFromHeader(header(req)));
  }

  /** E'lon qilingan, lekin hali kuchga kirmagan o'zgarishlar (web/mobil banneri). */
  @Public()
  @Get('updates')
  @Header('Cache-Control', 'public, max-age=60')
  @ApiZodQuery(legalDocumentQuerySchema)
  @ApiZodResponse(legalUpdatesSchema)
  updates(@ZodQuery(legalDocumentQuerySchema) q: Q, @Req() req: FastifyRequest) {
    return this.legal.updates(q.locale ?? localeFromHeader(header(req)));
  }

  /** Joriy oferta/maxfiylik versiyalari qabul qilinganmi. */
  @ApiBearerAuth()
  @Get('acceptance')
  @Header('Cache-Control', 'no-store')
  @ApiZodResponse(legalAcceptanceStatusSchema)
  status(@CurrentUser() user: AuthUser) {
    return this.acceptance.status(user.id);
  }

  /** "Roziman": kuchdagi versiyalarni qabul qilish (versiya, matn xeshi, vaqt, IP yoziladi). */
  @ApiBearerAuth()
  @Post('acceptance')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiZodBody(legalAcceptSchema)
  @ApiZodResponse(legalAcceptanceStatusSchema)
  async accept(
    @CurrentUser() user: AuthUser,
    @ZodBody(legalAcceptSchema) body: LegalAccept,
    @Req() req: FastifyRequest,
  ) {
    const meta = requestMeta(req);
    await this.acceptance.accept(user.id, body.codes, 'banner', meta);
    return this.acceptance.status(user.id);
  }
}
