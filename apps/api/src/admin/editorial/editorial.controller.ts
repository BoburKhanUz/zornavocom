import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  LOCALES,
  bannerPatchSchema,
  bannerUpsertSchema,
  cmsPagePatchSchema,
  cmsPageUpsertSchema,
  editorialPlaylistPatchSchema,
  editorialPlaylistUpsertSchema,
  homePublishSchema,
  homeSectionPatchSchema,
  homeSectionUpsertSchema,
  premierePatchSchema,
  premiereUpsertSchema,
  translationPatchSchema,
} from '@zornavo/shared';
import { z } from 'zod';
import { Audit } from '../../audit/audit.decorator';
import {
  CurrentUser,
  RequirePermission,
  RoutineStepUp,
} from '../../common/decorators/auth.decorators';
import {
  ApiZodBody,
  ApiZodQuery,
  ZodBody,
  ZodQuery,
} from '../../common/decorators/zod-api.decorators';
import type { AuthUser } from '../../common/security/auth-user';
import { EditorialService } from './editorial.service';

const localeQuery = z.object({ locale: z.enum(LOCALES).optional() });
const searchQuery = z.object({ q: z.string().trim().max(120).optional() });
type B<T extends z.ZodTypeAny> = z.infer<T>;

/** Muharrirlik: `editorial.manage` (bosh sahifa, bannerlar, premyeralar, pleylistlar), `cms.manage` (sahifalar, tarjimalar). */
@ApiTags('admin/editorial')
@ApiBearerAuth()
@Controller('admin/editorial')
export class EditorialController {
  constructor(private readonly editorial: EditorialService) {}

  // ---- bosh sahifa
  @RequirePermission('editorial.manage')
  @Get('home-sections')
  @ApiZodQuery(localeQuery)
  sections(@ZodQuery(localeQuery) q: B<typeof localeQuery>) {
    return this.editorial.listSections(q.locale);
  }

  @RequirePermission('editorial.manage')
  @Audit('editorial.home_section.create', { entityType: 'home_section' })
  @Post('home-sections')
  @ApiZodBody(homeSectionUpsertSchema)
  createSection(
    @ZodBody(homeSectionUpsertSchema) body: B<typeof homeSectionUpsertSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.editorial.createSection(body, user);
  }

  @RequirePermission('editorial.manage')
  @Audit('editorial.home_section.update', { entityType: 'home_section', entityIdParam: 'id' })
  @Patch('home-sections/:id')
  @ApiZodBody(homeSectionPatchSchema)
  patchSection(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(homeSectionPatchSchema) body: B<typeof homeSectionPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.editorial.patchSection(id, body, user);
  }

  @RequirePermission('editorial.manage')
  @Audit('editorial.home_section.delete', { entityType: 'home_section', entityIdParam: 'id' })
  @Delete('home-sections/:id')
  @HttpCode(204)
  deleteSection(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.editorial.deleteSection(id);
  }

  /** E'lon qilish — tinglovchilarga ko'rinadigan o'zgarish, shuning uchun step-up. */
  @RequirePermission('editorial.manage')
  @RoutineStepUp(1800)
  @Post('home/publish')
  @HttpCode(200)
  @ApiZodBody(homePublishSchema)
  publishHome(
    @ZodBody(homePublishSchema) body: B<typeof homePublishSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.editorial.publishHome(body, user);
  }

  // ---- bannerlar
  @RequirePermission('editorial.manage')
  @Get('banners')
  banners() {
    return this.editorial.listBanners();
  }

  @RequirePermission('editorial.manage')
  @Audit('editorial.banner.create', { entityType: 'banner' })
  @Post('banners')
  @ApiZodBody(bannerUpsertSchema)
  createBanner(
    @ZodBody(bannerUpsertSchema) body: B<typeof bannerUpsertSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.editorial.createBanner(body, user);
  }

  @RequirePermission('editorial.manage')
  @Audit('editorial.banner.update', { entityType: 'banner', entityIdParam: 'id' })
  @Patch('banners/:id')
  @ApiZodBody(bannerPatchSchema)
  patchBanner(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(bannerPatchSchema) body: B<typeof bannerPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.editorial.patchBanner(id, body, user);
  }

  @RequirePermission('editorial.manage')
  @Audit('editorial.banner.delete', { entityType: 'banner', entityIdParam: 'id' })
  @Delete('banners/:id')
  @HttpCode(204)
  deleteBanner(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.editorial.deleteFeatured(id, ['banner']);
  }

  // ---- premyeralar
  @RequirePermission('editorial.manage')
  @Get('premieres')
  premieres() {
    return this.editorial.listPremieres();
  }

  @RequirePermission('editorial.manage')
  @Audit('editorial.premiere.create', { entityType: 'featured_item' })
  @Post('premieres')
  @ApiZodBody(premiereUpsertSchema)
  createPremiere(
    @ZodBody(premiereUpsertSchema) body: B<typeof premiereUpsertSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.editorial.createPremiere(body, user);
  }

  @RequirePermission('editorial.manage')
  @Audit('editorial.premiere.update', { entityType: 'featured_item', entityIdParam: 'id' })
  @Patch('premieres/:id')
  @ApiZodBody(premierePatchSchema)
  patchPremiere(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(premierePatchSchema) body: B<typeof premierePatchSchema>,
  ) {
    return this.editorial.patchPremiere(id, body);
  }

  @RequirePermission('editorial.manage')
  @Audit('editorial.premiere.delete', { entityType: 'featured_item', entityIdParam: 'id' })
  @Delete('premieres/:id')
  @HttpCode(204)
  deletePremiere(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.editorial.deleteFeatured(id, ['premiere', 'featured']);
  }

  // ---- pleylistlar
  @RequirePermission('editorial.manage')
  @Get('playlists')
  playlists() {
    return this.editorial.listPlaylists();
  }

  @RequirePermission('editorial.manage')
  @Audit('editorial.playlist.create', { entityType: 'playlist' })
  @Post('playlists')
  @ApiZodBody(editorialPlaylistUpsertSchema)
  createPlaylist(
    @ZodBody(editorialPlaylistUpsertSchema) body: B<typeof editorialPlaylistUpsertSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.editorial.createPlaylist(body, user);
  }

  @RequirePermission('editorial.manage')
  @Audit('editorial.playlist.update', { entityType: 'playlist', entityIdParam: 'id' })
  @Patch('playlists/:id')
  @ApiZodBody(editorialPlaylistPatchSchema)
  patchPlaylist(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(editorialPlaylistPatchSchema) body: B<typeof editorialPlaylistPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.editorial.patchPlaylist(id, body, user);
  }

  // ---- statik sahifalar
  @RequirePermission('cms.manage')
  @Get('pages')
  pages() {
    return this.editorial.listPages();
  }

  @RequirePermission('cms.manage')
  @Audit('cms.page.create', { entityType: 'cms_page' })
  @Post('pages')
  @ApiZodBody(cmsPageUpsertSchema)
  createPage(
    @ZodBody(cmsPageUpsertSchema) body: B<typeof cmsPageUpsertSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.editorial.createPage(body, user);
  }

  @RequirePermission('cms.manage')
  @Audit('cms.page.update', { entityType: 'cms_page', entityIdParam: 'id' })
  @Patch('pages/:id')
  @ApiZodBody(cmsPagePatchSchema)
  patchPage(
    @Param('id', new ParseUUIDPipe()) id: string,
    @ZodBody(cmsPagePatchSchema) body: B<typeof cmsPagePatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.editorial.patchPage(id, body, user);
  }

  // ---- tarjimalar
  @RequirePermission('cms.manage')
  @Get('translations')
  @ApiZodQuery(searchQuery)
  translations(@ZodQuery(searchQuery) q: B<typeof searchQuery>) {
    return this.editorial.listTranslations(q.q);
  }

  @RequirePermission('cms.manage')
  @Audit('cms.translation.update', { entityType: 'translation', entityIdParam: 'key' })
  @Patch('translations/:key')
  @ApiZodBody(translationPatchSchema)
  patchTranslation(
    @Param('key') key: string,
    @ZodBody(translationPatchSchema) body: B<typeof translationPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.editorial.patchTranslation(key, body, user);
  }
}
