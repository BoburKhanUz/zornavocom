import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { albumDetailSchema, artistDetailSchema, trackDetailSchema } from '@zornavo/shared';
import { CurrentUser, Public } from '../common/decorators/auth.decorators';
import { ApiZodResponse } from '../common/decorators/zod-api.decorators';
import type { AuthUser } from '../common/security/auth-user';
import { CatalogService } from './catalog.service';

/**
 * Katalog ochiq (ro'yxatdan o'tmagan ham ko'radi), ijro esa faqat kirganlarga. `:id` — UUID yoki slug.
 * `GET /home` — DiscoveryModule (admin sozlagan bo'limlar, `homeFeedSchema`).
 */
@ApiTags('catalog')
@Public()
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('tracks/:id')
  @ApiZodResponse(trackDetailSchema)
  track(@Param('id') id: string, @CurrentUser() user?: AuthUser) {
    return this.catalog.track(id, user?.id);
  }

  @Get('albums/:id')
  @ApiZodResponse(albumDetailSchema)
  album(@Param('id') id: string, @CurrentUser() user?: AuthUser) {
    return this.catalog.album(id, user?.id);
  }

  @Get('artists/:id')
  @ApiZodResponse(artistDetailSchema)
  artist(@Param('id') id: string, @CurrentUser() user?: AuthUser) {
    return this.catalog.artist(id, user?.id);
  }
}
