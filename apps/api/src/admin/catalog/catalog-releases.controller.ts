import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  adminArtistCreateSchema,
  adminReleaseCreateSchema,
  adminReleaseUpdateSchema,
  adminReleaseUploadSchema,
  releaseDetailSchema,
  studioUploadCompleteSchema,
  studioUploadTicketSchema,
  type AdminArtistCreate,
  type AdminReleaseUpdate,
  type AdminReleaseUpload,
  type StudioUploadComplete,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
import {
  CurrentUser,
  RequirePermission,
  RoutineStepUp,
} from '../../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodResponse, ZodBody } from '../../common/decorators/zod-api.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { StudioReleasesService } from '../../studio/releases/studio-releases.service';
import { StudioUploadsService } from '../../studio/uploads/studio-uploads.service';
import { CatalogReleasesService } from './catalog-releases.service';

const uuidPipe = () => new ParseUUIDPipe();

/**
 * "Qo'shiq qo'shish" va ommaviy import: xodim fayl yuklaydi va relizni moderatsiyaga yuboradi (`catalog.write`).
 * Reliz bu yerda e'lon qilinmaydi — chiqarish faqat `moderation.review` + step-up bilan, shuning uchun uzoq importni
 * uzib qo'ymaslik uchun yuklash va reliz yaratishda step-up yo'q. Yangi artist sahifasi darhol ochiladi — step-up bor.
 */
@ApiTags('admin/catalog')
@ApiBearerAuth()
@RequirePermission('catalog.write')
@Controller('admin/catalog')
export class CatalogReleasesController {
  constructor(
    private readonly catalog: CatalogReleasesService,
    private readonly releases: StudioReleasesService,
    private readonly uploads: StudioUploadsService,
  ) {}

  @RoutineStepUp(1800)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('artists')
  @HttpCode(201)
  @ApiZodBody(adminArtistCreateSchema)
  createArtist(
    @ZodBody(adminArtistCreateSchema) body: AdminArtistCreate,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.createArtist(body, user);
  }

  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @Post('uploads')
  @HttpCode(201)
  @ApiZodBody(adminReleaseUploadSchema)
  @ApiZodResponse(studioUploadTicketSchema)
  createUpload(
    @ZodBody(adminReleaseUploadSchema) body: AdminReleaseUpload,
    @CurrentUser() user: AuthUser,
  ) {
    return this.uploads.create(user, body, { asStaff: true });
  }

  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @Post('uploads/:id/complete')
  @HttpCode(200)
  @ApiZodBody(studioUploadCompleteSchema)
  completeUpload(
    @Param('id', uuidPipe()) id: string,
    @ZodBody(studioUploadCompleteSchema) body: StudioUploadComplete,
    @CurrentUser() user: AuthUser,
  ) {
    return this.uploads.complete(user, id, body);
  }

  @Delete('uploads/:id')
  @HttpCode(204)
  async abortUpload(@Param('id', uuidPipe()) id: string, @CurrentUser() user: AuthUser) {
    await this.uploads.abort(user, id);
  }

  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('releases')
  @HttpCode(201)
  @ApiZodBody(adminReleaseCreateSchema)
  createRelease(
    @ZodBody(adminReleaseCreateSchema) body: z.output<typeof adminReleaseCreateSchema>,
    @CurrentUser() user: AuthUser,
    @Req() req: FastifyRequest,
  ) {
    return this.catalog.createRelease(body, user, req);
  }

  /** Holat: audio qayta ishlanishi (`tracks[].audio.status`) va reliz statusi. */
  @Get('releases/:id')
  @ApiZodResponse(releaseDetailSchema)
  release(@Param('id', uuidPipe()) id: string, @CurrentUser() user: AuthUser) {
    return this.releases.detail(user, id);
  }

  /** Tahrirlash sahifasi. Chiqqan relizni ham darhol o'zgartiradi — shuning uchun step-up. */
  @RoutineStepUp(1800)
  @Audit('catalog.release.update', { entityType: 'album', entityIdParam: 'id' })
  @Patch('releases/:id')
  @ApiZodBody(adminReleaseUpdateSchema)
  @ApiZodResponse(releaseDetailSchema)
  updateRelease(
    @Param('id', uuidPipe()) id: string,
    @ZodBody(adminReleaseUpdateSchema) body: AdminReleaseUpdate,
    @CurrentUser() user: AuthUser,
  ) {
    return this.catalog.updateRelease(id, body, user);
  }
}
