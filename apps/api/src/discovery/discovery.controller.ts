import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  artistDiscographySchema,
  artistTopTracksSchema,
  collectionDetailSchema,
  collectionSummarySchema,
  discoveryGenreSchema,
  discoveryMoodSchema,
  genreDetailSchema,
  homeFeedSchema,
  idOrSlugParamSchema,
  lyricsQuerySchema,
  moodDetailSchema,
  paginated,
  relatedArtistsSchema,
  trackLyricsSchema,
} from '@zornavo/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentUser, Public } from '../common/decorators/auth.decorators';
import { ApiZodQuery, ApiZodResponse, ZodQuery } from '../common/decorators/zod-api.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { AuthUser } from '../common/security/auth-user';
import { decodeCursor } from '../search/search.service';
import { ArtistExtrasService } from './artists/artist-extras.service';
import { CollectionsService } from './collections/collections.service';
import { CatalogReadService } from './common/catalog-read.service';
import { sendCached, type HttpCachePolicy } from './common/http-cache';
import { GenresService } from './genres/genres.service';
import { HomeService } from './home/home.service';
import { LyricsService } from './lyrics/lyrics.service';

const idParam = new ZodValidationPipe(idOrSlugParamSchema);
const homeQuery = z.object({ platform: z.string().max(16).optional() });
const collectionsQuery = z.object({
  genre: idOrSlugParamSchema.optional(),
  mood: idOrSlugParamSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(200).optional(),
});

/** Kesh siyosatlari: katalog ma'lumotlari tez-tez o'zgarmaydi; shaxsiy javoblar faqat brauzerda (private). */
const policy = (
  user: AuthUser | undefined,
  maxAge: number,
  sMaxAge: number,
  swr = sMaxAge * 4,
): HttpCachePolicy => ({
  maxAge,
  sMaxAge,
  staleWhileRevalidate: swr,
  personalised: Boolean(user),
});

/**
 * Ochiq kashfiyot endpointlari (ro'yxatdan o'tmagan ham ko'radi; token bo'lsa — shaxsiylashtiriladi):
 * bosh sahifa, janr/kayfiyat, to'plamlar, qo'shiq matni, artist sahifasi qo'shimchalari.
 */
@ApiTags('discovery')
@Public()
@Controller()
export class DiscoveryController {
  constructor(
    private readonly read: CatalogReadService,
    private readonly home: HomeService,
    private readonly genres: GenresService,
    private readonly collections: CollectionsService,
    private readonly lyrics: LyricsService,
    private readonly artists: ArtistExtrasService,
  ) {}

  @Get('home')
  @ApiZodQuery(homeQuery)
  @ApiZodResponse(homeFeedSchema)
  async homeFeed(
    @ZodQuery(homeQuery) q: z.infer<typeof homeQuery>,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user, q.platform);
    return sendCached(req, reply, await this.home.home(viewer), policy(user, 60, 120));
  }

  @Get('genres')
  @ApiZodResponse(z.array(discoveryGenreSchema))
  async genreList(
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return sendCached(req, reply, await this.genres.genres(viewer), {
      maxAge: 3600,
      sMaxAge: 3600,
      staleWhileRevalidate: 86400,
      personalised: false,
    });
  }

  @Get('genres/:id')
  @ApiZodResponse(genreDetailSchema)
  async genre(
    @Param('id', idParam) id: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return sendCached(req, reply, await this.genres.genre(id, viewer), policy(user, 120, 300));
  }

  @Get('moods')
  @ApiZodResponse(z.array(discoveryMoodSchema))
  async moodList(
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return sendCached(req, reply, await this.genres.moods(viewer), {
      maxAge: 3600,
      sMaxAge: 3600,
      staleWhileRevalidate: 86400,
      personalised: false,
    });
  }

  @Get('moods/:id')
  @ApiZodResponse(moodDetailSchema)
  async mood(
    @Param('id', idParam) id: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return sendCached(req, reply, await this.genres.mood(id, viewer), policy(user, 120, 300));
  }

  @Get('collections')
  @ApiZodQuery(collectionsQuery)
  @ApiZodResponse(paginated(collectionSummarySchema))
  async collectionList(
    @ZodQuery(collectionsQuery) q: z.infer<typeof collectionsQuery>,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    const result = await this.collections.list(
      { genre: q.genre, mood: q.mood, limit: q.limit, offset: decodeCursor(q.cursor) },
      viewer,
    );
    return sendCached(req, reply, result, {
      maxAge: 120,
      sMaxAge: 300,
      staleWhileRevalidate: 1200,
      personalised: false,
    });
  }

  @Get('collections/:id')
  @ApiZodResponse(collectionDetailSchema)
  async collection(
    @Param('id', idParam) id: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return sendCached(req, reply, await this.collections.detail(id, viewer), policy(user, 60, 300));
  }

  @Get('tracks/:id/lyrics')
  @ApiZodQuery(lyricsQuerySchema)
  @ApiZodResponse(trackLyricsSchema)
  async trackLyrics(
    @Param('id', idParam) id: string,
    @Query(new ZodValidationPipe(lyricsQuerySchema)) q: z.infer<typeof lyricsQuerySchema>,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return sendCached(
      req,
      reply,
      await this.lyrics.get(id, q.lang, viewer),
      policy(user, 3600, 86400, 86400),
    );
  }

  @Get('artists/:id/top-tracks')
  @ApiZodResponse(artistTopTracksSchema)
  async artistTop(
    @Param('id', idParam) id: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return sendCached(req, reply, await this.artists.topTracks(id, viewer), policy(user, 300, 600));
  }

  @Get('artists/:id/discography')
  @ApiZodResponse(artistDiscographySchema)
  async artistDiscography(
    @Param('id', idParam) id: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.read.viewer(req, user);
    return sendCached(
      req,
      reply,
      await this.artists.discography(id, viewer),
      policy(user, 300, 600),
    );
  }

  @Get('artists/:id/related')
  @ApiZodResponse(relatedArtistsSchema)
  async artistRelated(
    @Param('id', idParam) id: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
    @CurrentUser() user?: AuthUser,
  ) {
    await this.read.viewer(req, user);
    return sendCached(req, reply, await this.artists.related(id), {
      maxAge: 3600,
      sMaxAge: 3600,
      staleWhileRevalidate: 86400,
      personalised: false,
    });
  }
}
