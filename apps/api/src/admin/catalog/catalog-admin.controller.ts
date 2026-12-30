import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  adminArtistDetailSchema,
  adminListQuerySchema,
  bulkImportRequestSchema,
  catalogAlbumPatchSchema,
  catalogArtistPatchSchema,
  catalogTrackPatchSchema,
  duplicateMergeSchema,
  genrePatchSchema,
  genreUpsertSchema,
  historyQuerySchema,
  mergeRequestSchema,
  ringtoneCreateSchema,
  ringtonePatchSchema,
  videoCreateSchema,
  videoPatchSchema,
  videoReplaceFileSchema,
  type AdminListQuery,
} from '@zornavo/shared';
import { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
import {
  CurrentUser,
  RequirePermission,
  RoutineStepUp,
  StepUp,
} from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { CatalogAdminService } from './catalog-admin.service';
import { CatalogOpsService } from './catalog-ops.service';

const pairId = z.string().regex(/^(meta-[0-9a-f-]{36}-[0-9a-f-]{36}|[0-9a-f-]{36})$/);
const PairParam = () =>
  Param('id', {
    transform: (v: string) => {
      if (!pairId.safeParse(v).success)
        throw Errors.badRequest('VALIDATION_ERROR', "Juftlik ID noto'g'ri");
      return v;
    },
  });

/** Katalog admini. O'qish — `catalog.read`, tahrir — `catalog.write` (+ step-up), birlashtirish — `catalog.merge`, import — `catalog.import`. */
@ApiTags('admin/catalog')
@ApiBearerAuth()
@Controller('admin/catalog')
export class CatalogAdminController {
  constructor(
    private readonly catalog: CatalogAdminService,
    private readonly ops: CatalogOpsService,
  ) {}

  // ---- artistlar / albomlar / treklar
  @RequirePermission('catalog.read')
  @Get('artists')
  @ApiZodQuery(adminListQuerySchema)
  artists(@ZodQuery(adminListQuerySchema) q: AdminListQuery) {
    return this.catalog.listArtists(q);
  }

  @RequirePermission('catalog.read')
  @Get('artists/:id')
  @ApiZodResponse(adminArtistDetailSchema)
  artist(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.catalog.artistDetail(id);
  }

  @RequirePermission('catalog.write')
  @RoutineStepUp(1800)
  @Audit('catalog.artist.update', { entityType: 'artist', entityIdParam: 'id' })
  @Patch('artists/:id')
  @ApiZodBody(catalogArtistPatchSchema)
  patchArtist(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(catalogArtistPatchSchema) body: z.infer<typeof catalogArtistPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.patchArtist(id, body, user);
  }

  @RequirePermission('catalog.read')
  @Get('albums')
  @ApiZodQuery(adminListQuerySchema)
  albums(@ZodQuery(adminListQuerySchema) q: AdminListQuery) {
    return this.catalog.listAlbums(q);
  }

  @RequirePermission('catalog.write')
  @RoutineStepUp(1800)
  @Audit('catalog.album.update', { entityType: 'album', entityIdParam: 'id' })
  @Patch('albums/:id')
  @ApiZodBody(catalogAlbumPatchSchema)
  patchAlbum(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(catalogAlbumPatchSchema) body: z.infer<typeof catalogAlbumPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.patchAlbum(id, body, user);
  }

  @RequirePermission('catalog.read')
  @Get('tracks')
  @ApiZodQuery(adminListQuerySchema)
  tracks(@ZodQuery(adminListQuerySchema) q: AdminListQuery) {
    return this.catalog.listTracks(q);
  }

  @RequirePermission('catalog.write')
  @RoutineStepUp(1800)
  @Audit('catalog.track.update', { entityType: 'track', entityIdParam: 'id' })
  @Patch('tracks/:id')
  @ApiZodBody(catalogTrackPatchSchema)
  patchTrack(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(catalogTrackPatchSchema) body: z.infer<typeof catalogTrackPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.patchTrack(id, body, user);
  }

  // ---- janrlar
  @RequirePermission('catalog.read')
  @Get('genres')
  genres() {
    return this.catalog.listGenres();
  }

  @RequirePermission('catalog.write')
  @RoutineStepUp(1800)
  @Audit('catalog.genre.create', { entityType: 'genre' })
  @Post('genres')
  @ApiZodBody(genreUpsertSchema)
  createGenre(
    @ZodBody(genreUpsertSchema) body: z.infer<typeof genreUpsertSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.createGenre(body, user);
  }

  @RequirePermission('catalog.write')
  @RoutineStepUp(1800)
  @Audit('catalog.genre.update', { entityType: 'genre', entityIdParam: 'id' })
  @Patch('genres/:id')
  @ApiZodBody(genrePatchSchema)
  patchGenre(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(genrePatchSchema) body: z.infer<typeof genrePatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.patchGenre(id, body, user);
  }

  // ---- videolar / ringtonlar
  @RequirePermission('catalog.read')
  @Get('videos')
  @ApiZodQuery(adminListQuerySchema)
  videos(@ZodQuery(adminListQuerySchema) q: AdminListQuery) {
    return this.catalog.listVideos(q);
  }

  @RequirePermission('catalog.write')
  @RoutineStepUp(1800)
  @Audit('catalog.video.create', { entityType: 'video' })
  @Post('videos')
  @ApiZodBody(videoCreateSchema)
  createVideo(
    @ZodBody(videoCreateSchema) body: z.infer<typeof videoCreateSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.createVideo(body, user);
  }

  /** Yuklangan klipni panelda ko'rish: qisqa muddatli imzolangan HLS (`moderation_preview_ttl_sec`). */
  @RequirePermission('catalog.read')
  @Get('videos/:id/preview')
  videoPreview(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.catalog.videoPreview(id);
  }

  @RequirePermission('catalog.write')
  @RoutineStepUp(1800)
  @Audit('catalog.video.update', { entityType: 'video', entityIdParam: 'id' })
  @Patch('videos/:id')
  @ApiZodBody(videoPatchSchema)
  patchVideo(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(videoPatchSchema) body: z.infer<typeof videoPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.patchVideo(id, body, user);
  }

  @RequirePermission('catalog.write')
  @RoutineStepUp(1800)
  @Audit('catalog.video.replace_file', { entityType: 'video', entityIdParam: 'id' })
  @Post('videos/:id/file')
  @HttpCode(200)
  @ApiZodBody(videoReplaceFileSchema)
  replaceVideoFile(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(videoReplaceFileSchema) body: z.infer<typeof videoReplaceFileSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.replaceVideoFile(id, body, user);
  }

  @RequirePermission('catalog.read')
  @Get('ringtones')
  @ApiZodQuery(adminListQuerySchema)
  ringtones(@ZodQuery(adminListQuerySchema) q: AdminListQuery) {
    return this.catalog.listRingtones(q);
  }

  @RequirePermission('catalog.write')
  @RoutineStepUp(1800)
  @Audit('catalog.ringtone.create', { entityType: 'ringtone' })
  @Post('ringtones')
  @ApiZodBody(ringtoneCreateSchema)
  createRingtone(
    @ZodBody(ringtoneCreateSchema) body: z.infer<typeof ringtoneCreateSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.createRingtone(body, user);
  }

  @RequirePermission('catalog.write')
  @RoutineStepUp(1800)
  @Audit('catalog.ringtone.update', { entityType: 'ringtone', entityIdParam: 'id' })
  @Patch('ringtones/:id')
  @ApiZodBody(ringtonePatchSchema)
  patchRingtone(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(ringtonePatchSchema) body: z.infer<typeof ringtonePatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.patchRingtone(id, body, user);
  }

  // ---- tarix
  @RequirePermission('catalog.read')
  @Get('history')
  @ApiZodQuery(historyQuerySchema)
  history(@ZodQuery(historyQuerySchema) q: z.infer<typeof historyQuerySchema>) {
    return this.ops.history(q);
  }

  @RequirePermission('catalog.write')
  @RoutineStepUp(600)
  @Audit('catalog.revert', { entityType: 'entity_change', entityIdParam: 'id' })
  @Post('history/:id/revert')
  @HttpCode(200)
  revert(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.ops.revert(id, user);
  }

  // ---- dublikatlar / birlashtirish
  @RequirePermission('catalog.read')
  @Get('duplicates')
  duplicates() {
    return this.ops.duplicates();
  }

  @RequirePermission('catalog.merge')
  @RoutineStepUp(600)
  @Audit('catalog.duplicate.dismiss', { entityType: 'duplicate_pair', entityIdParam: 'id' })
  @Post('duplicates/:id/dismiss')
  @HttpCode(204)
  dismiss(@PairParam() id: string, @CurrentUser() user: AuthUser) {
    return this.ops.dismissDuplicate(id, user);
  }

  @RequirePermission('catalog.merge')
  @StepUp(600)
  @Audit('catalog.duplicate.merge', { entityType: 'duplicate_pair', entityIdParam: 'id' })
  @Post('duplicates/:id/merge')
  @HttpCode(200)
  @ApiZodBody(duplicateMergeSchema)
  mergeDuplicate(
    @PairParam() id: string,
    @ZodBody(duplicateMergeSchema) body: z.infer<typeof duplicateMergeSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ops.mergeDuplicate(id, body.primary, user);
  }

  @RequirePermission('catalog.merge')
  @StepUp(600)
  @Audit('catalog.merge', { entityType: 'entity_merge' })
  @Post('merge')
  @HttpCode(200)
  @ApiZodBody(mergeRequestSchema)
  merge(
    @ZodBody(mergeRequestSchema) body: z.infer<typeof mergeRequestSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ops.merge(body, user);
  }

  // ---- import
  @RequirePermission('catalog.import')
  @RoutineStepUp(1800)
  @Post('import')
  @HttpCode(200)
  @ApiZodBody(bulkImportRequestSchema)
  importCsv(
    @ZodBody(bulkImportRequestSchema) body: z.infer<typeof bulkImportRequestSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ops.importCsv(body, user);
  }

  @RequirePermission('catalog.import')
  @Get('import/:id')
  importJob(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.ops.importJob(id, user);
  }
}
