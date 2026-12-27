import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  albumRevisionCreateSchema,
  availabilityUpdateSchema,
  lyricsUpdateSchema,
  releaseCreateSchema,
  releaseDetailSchema,
  releaseSubmitResultSchema,
  releaseSummarySchema,
  releaseUpdateSchema,
  revisionSchema,
  rightsSplitsUpdateSchema,
  studioScopeQuerySchema,
  studioTakedownRequestSchema,
  studioTrackInputSchema,
  studioTrackUpdateSchema,
  takedownResultSchema,
  trackOrderSchema,
  trackRevisionCreateSchema,
  type AvailabilityUpdate,
  type LyricsUpdate,
  type ReleaseCreate,
  type ReleaseUpdate,
  type RightsSplitsUpdate,
  type StudioTrackInput,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { StudioMfaGuard } from '../common/studio-mfa.guard';
import { StudioScopeService } from '../common/studio-scope.service';
import { StudioReleasesService } from './studio-releases.service';
import { StudioRevisionsService } from './studio-revisions.service';

type Scope = z.infer<typeof studioScopeQuerySchema>;
const uuidPipe = () => new ParseUUIDPipe();

@ApiTags('studio')
@ApiBearerAuth()
@UseGuards(StudioMfaGuard)
@Controller('studio')
export class StudioReleasesController {
  constructor(
    private readonly releases: StudioReleasesService,
    private readonly revisions: StudioRevisionsService,
    private readonly scope: StudioScopeService,
  ) {}

  @Get('artist/releases')
  @ApiZodResponse(z.array(releaseSummarySchema))
  async artistReleases(@CurrentUser() user: AuthUser, @ZodQuery(studioScopeQuerySchema) q: Scope) {
    return this.releases.listForArtist(await this.scope.artistId(user, q.artistId, 'view'));
  }

  @Get('label/releases')
  @ApiZodResponse(z.array(releaseSummarySchema))
  async labelReleases(@CurrentUser() user: AuthUser, @ZodQuery(studioScopeQuerySchema) q: Scope) {
    return this.releases.listForLabel(await this.scope.labelId(user, q.labelId, 'viewer'));
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('releases')
  @HttpCode(201)
  @ApiZodBody(releaseCreateSchema)
  @ApiZodResponse(releaseDetailSchema)
  create(
    @CurrentUser() user: AuthUser,
    @ZodBody(releaseCreateSchema) body: ReleaseCreate,
    @Req() req: FastifyRequest,
  ) {
    return this.releases.create(user, body, req);
  }

  @Get('releases/:id')
  @ApiZodResponse(releaseDetailSchema)
  detail(@CurrentUser() user: AuthUser, @Param('id', uuidPipe()) id: string) {
    return this.releases.detail(user, id);
  }

  @Patch('releases/:id')
  @ApiZodBody(releaseUpdateSchema)
  @ApiZodResponse(releaseDetailSchema)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(releaseUpdateSchema) body: ReleaseUpdate,
    @Req() req: FastifyRequest,
  ) {
    return this.releases.update(user, id, body, req);
  }

  @Delete('releases/:id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    await this.releases.remove(user, id, req);
  }

  @Post('releases/:id/tracks')
  @HttpCode(201)
  @ApiZodBody(studioTrackInputSchema)
  @ApiZodResponse(releaseDetailSchema)
  addTrack(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(studioTrackInputSchema) body: StudioTrackInput,
    @Req() req: FastifyRequest,
  ) {
    return this.releases.addTrack(user, id, body, req);
  }

  @Put('releases/:id/tracks/order')
  @ApiZodBody(trackOrderSchema)
  @ApiZodResponse(releaseDetailSchema)
  reorder(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(trackOrderSchema) body: z.infer<typeof trackOrderSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.releases.reorder(user, id, body.items, req);
  }

  @Patch('releases/:id/tracks/:trackId')
  @ApiZodBody(studioTrackUpdateSchema)
  @ApiZodResponse(releaseDetailSchema)
  updateTrack(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Param('trackId', uuidPipe()) trackId: string,
    @ZodBody(studioTrackUpdateSchema) body: Partial<StudioTrackInput>,
    @Req() req: FastifyRequest,
  ) {
    return this.releases.updateTrack(user, id, trackId, body, req);
  }

  @Delete('releases/:id/tracks/:trackId')
  @ApiZodResponse(releaseDetailSchema)
  removeTrack(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Param('trackId', uuidPipe()) trackId: string,
    @Req() req: FastifyRequest,
  ) {
    return this.releases.removeTrack(user, id, trackId, req);
  }

  /** Qo'shiq matni: oddiy matn va/yoki sinxron LRC (sinxronlash muharriri natijasi). */
  @Put('releases/:id/tracks/:trackId/lyrics')
  @ApiZodBody(lyricsUpdateSchema)
  @ApiZodResponse(releaseDetailSchema)
  lyrics(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Param('trackId', uuidPipe()) trackId: string,
    @ZodBody(lyricsUpdateSchema) body: LyricsUpdate,
    @Req() req: FastifyRequest,
  ) {
    return this.releases.saveLyrics(user, id, trackId, body, req);
  }

  /** Daromad bo'linishi: append-only, yig'indi 10000. */
  @Put('releases/:id/tracks/:trackId/splits')
  @ApiZodBody(rightsSplitsUpdateSchema)
  @ApiZodResponse(releaseDetailSchema)
  splits(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Param('trackId', uuidPipe()) trackId: string,
    @ZodBody(rightsSplitsUpdateSchema) body: RightsSplitsUpdate,
    @Req() req: FastifyRequest,
  ) {
    return this.releases.saveSplits(user, id, trackId, body, req);
  }

  @Put('releases/:id/availability')
  @ApiZodBody(availabilityUpdateSchema)
  @ApiZodResponse(releaseDetailSchema)
  availability(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(availabilityUpdateSchema) body: AvailabilityUpdate,
    @Req() req: FastifyRequest,
  ) {
    return this.releases.setAvailability(user, id, body, req);
  }

  /** Hududiy cheklovni olib tashlash — hamma joyda mavjud. */
  @Delete('releases/:id/availability')
  @ApiZodResponse(releaseDetailSchema)
  worldwide(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    return this.releases.setAvailability(user, id, null, req);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('releases/:id/submit')
  @HttpCode(200)
  @ApiZodResponse(releaseSubmitResultSchema)
  submit(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @Req() req: FastifyRequest,
  ) {
    return this.releases.submit(user, id, req);
  }

  @Get('releases/:id/revisions')
  @ApiZodResponse(z.array(revisionSchema))
  listRevisions(@CurrentUser() user: AuthUser, @Param('id', uuidPipe()) id: string) {
    return this.revisions.listRevisions(user, id);
  }

  @Post('releases/:id/revisions')
  @HttpCode(201)
  @ApiZodBody(albumRevisionCreateSchema)
  @ApiZodResponse(revisionSchema)
  albumRevision(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(albumRevisionCreateSchema) body: z.infer<typeof albumRevisionCreateSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.revisions.createAlbumRevision(user, id, body, req);
  }

  @Post('tracks/:trackId/revisions')
  @HttpCode(201)
  @ApiZodBody(trackRevisionCreateSchema)
  @ApiZodResponse(revisionSchema)
  trackRevision(
    @CurrentUser() user: AuthUser,
    @Param('trackId', uuidPipe()) trackId: string,
    @ZodBody(trackRevisionCreateSchema) body: z.infer<typeof trackRevisionCreateSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.revisions.createTrackRevision(user, trackId, body, req);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('releases/:id/takedown')
  @HttpCode(201)
  @ApiZodBody(studioTakedownRequestSchema)
  @ApiZodResponse(takedownResultSchema)
  takedown(
    @CurrentUser() user: AuthUser,
    @Param('id', uuidPipe()) id: string,
    @ZodBody(studioTakedownRequestSchema) body: z.infer<typeof studioTakedownRequestSchema>,
    @Req() req: FastifyRequest,
  ) {
    return this.revisions.requestTakedown(user, id, body, req);
  }
}
