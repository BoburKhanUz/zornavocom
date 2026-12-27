import { Controller, Delete, Get, HttpCode, Logger, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  deleteRecentSearchQuerySchema,
  recentSearchesSchema,
  recordRecentSearchSchema,
  searchQuerySchema,
  searchResultSchema,
  searchSuggestionsSchema,
  searchSuggestQuerySchema,
  SEARCH_ENTITIES,
  type RecordRecentSearch,
  type SearchQuery,
} from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Audit } from '../audit/audit.decorator';
import { CurrentUser, Public, RequirePermission } from '../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../common/decorators/zod-api.decorators';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { CatalogReadService } from '../discovery/common/catalog-read.service';
import { sendCached } from '../discovery/common/http-cache';
import { MeiliClient } from './meili.client';
import { RecentSearchesService } from './recent-searches.service';
import { SearchIndexService } from './search-index.service';
import { SearchService } from './search.service';

const reindexBody = z
  .object({ entity: z.enum(SEARCH_ENTITIES).optional() })
  .nullish()
  .transform((v) => ({ entity: v?.entity }));

@ApiTags('search')
@Controller()
export class SearchController {
  private readonly logger = new Logger(SearchController.name);

  constructor(
    private readonly search: SearchService,
    private readonly recent: RecentSearchesService,
    private readonly read: CatalogReadService,
    private readonly index: SearchIndexService,
    private readonly meili: MeiliClient,
  ) {}

  /** Qidiruv: `type=all` — har turdan bir nechta + eng yaxshi natija; aniq `type` — sahifalanadi (`cursor`). */
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('search')
  @ApiZodQuery(searchQuerySchema)
  @ApiZodResponse(searchResultSchema)
  async query(
    @ZodQuery(searchQuerySchema) q: SearchQuery,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    const result = await this.search.search(q, viewer);
    return sendCached(req, reply, result, {
      maxAge: 30,
      sMaxAge: 120,
      staleWhileRevalidate: 300,
      personalised: Boolean(user),
    });
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('search/suggest')
  @ApiZodQuery(searchSuggestQuerySchema)
  @ApiZodResponse(searchSuggestionsSchema)
  async suggest(
    @ZodQuery(searchSuggestQuerySchema) q: z.infer<typeof searchSuggestQuerySchema>,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    const recent = user ? await this.recent.queries(user.id) : [];
    const result = await this.search.suggest(q.q, q.limit, viewer, recent);
    return sendCached(req, reply, result, {
      maxAge: 30,
      sMaxAge: 120,
      personalised: Boolean(user),
    });
  }

  // ---------- So'nggi qidiruvlar (faqat egasi) ----------
  @ApiBearerAuth()
  @Get('me/search/recent')
  @ApiZodResponse(recentSearchesSchema)
  recentList(@CurrentUser() user: AuthUser) {
    return this.recent.list(user.id);
  }

  @ApiBearerAuth()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('me/search/recent')
  @HttpCode(200)
  @ApiZodBody(recordRecentSearchSchema)
  @ApiZodResponse(recentSearchesSchema)
  recentRecord(
    @CurrentUser() user: AuthUser,
    @ZodBody(recordRecentSearchSchema) body: RecordRecentSearch,
  ) {
    return this.recent.record(user.id, body);
  }

  @ApiBearerAuth()
  @Delete('me/search/recent')
  @HttpCode(204)
  @ApiZodQuery(deleteRecentSearchQuerySchema)
  async recentDelete(
    @CurrentUser() user: AuthUser,
    @ZodQuery(deleteRecentSearchQuerySchema) q: z.infer<typeof deleteRecentSearchQuerySchema>,
  ) {
    await this.recent.remove(user.id, q.q);
  }

  // ---------- Admin: indeks holati va to'liq qayta indekslash ----------
  @ApiBearerAuth()
  @RequirePermission('catalog.read')
  @Get('admin/search/status')
  async status() {
    return {
      enabled: this.meili.enabled,
      healthy: await this.meili.health(),
      prefix: this.meili.prefix,
    };
  }

  @ApiBearerAuth()
  @RequirePermission('catalog.write')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Audit('search.reindex', { entityType: 'search_index' })
  @Post('admin/search/reindex')
  @HttpCode(202)
  async reindex(@ZodBody(reindexBody) body: { entity?: (typeof SEARCH_ENTITIES)[number] }) {
    if (!this.meili.enabled || !(await this.meili.health()))
      throw Errors.serviceUnavailable('SEARCH_UNAVAILABLE', 'Meilisearch mavjud emas');
    // Uzoq davom etadi — fonda; natija logda. Indeks almashtirish atomik, shuning uchun qidiruv uzilmaydi.
    void this.index
      .reindexAll(body.entity)
      .catch((err) => this.logger.error({ err }, 'Qayta indekslash muvaffaqiyatsiz'));
    return { started: true, entity: body.entity ?? 'all' };
  }
}
