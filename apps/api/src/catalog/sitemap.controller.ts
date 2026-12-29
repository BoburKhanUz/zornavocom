import { Controller, Get, Header, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  SITEMAP_TYPES,
  sitemapIndexSchema,
  sitemapPageQuerySchema,
  sitemapPageSchema,
} from '@zornavo/shared';
import { z } from 'zod';
import { Public } from '../common/decorators/auth.decorators';
import { ApiZodQuery, ApiZodResponse, ZodQuery } from '../common/decorators/zod-api.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SitemapService } from './sitemap.service';

const typeSchema = z.enum(SITEMAP_TYPES);
const typeParam = new ZodValidationPipe(typeSchema);

/** `zornavo.com/sitemap.xml` manbasi. Mehmon kirishi yopilsa (`guest_access_web`) GuestAccessGuard bu yerni ham yopadi. */
@ApiTags('catalog')
@Public()
@Controller('sitemap')
export class SitemapController {
  constructor(private readonly sitemap: SitemapService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=300')
  @ApiZodResponse(sitemapIndexSchema)
  index() {
    return this.sitemap.index();
  }

  @Get(':type')
  @Header('Cache-Control', 'public, max-age=300')
  @ApiZodQuery(sitemapPageQuerySchema)
  @ApiZodResponse(sitemapPageSchema)
  page(
    @Param('type', typeParam) type: z.infer<typeof typeSchema>,
    @ZodQuery(sitemapPageQuerySchema) q: z.infer<typeof sitemapPageQuerySchema>,
  ) {
    return this.sitemap.page(type, q.page);
  }
}
