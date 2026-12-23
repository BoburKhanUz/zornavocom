import { Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  addPlaylistTracksResultSchema,
  addPlaylistTracksSchema,
  collabInviteSchema,
  createPlaylistSchema,
  joinPlaylistSchema,
  listQuerySchema,
  movePlaylistItemSchema,
  pagedPlaylistsSchema,
  playlistCollaboratorsSchema,
  playlistDetailSchema,
  playlistSummarySchema,
  playlistViewQuerySchema,
  removePlaylistItemsSchema,
  reorderPlaylistSchema,
  setCoverSchema,
  updatePlaylistSchema,
  type AddPlaylistTracks,
  type CreatePlaylist,
  type JoinPlaylist,
  type ListQuery,
  type MovePlaylistItem,
  type ReorderPlaylist,
  type SetCover,
  type UpdatePlaylist,
} from '@zornavo/shared';
import { z } from 'zod';
import { CurrentUser, Public } from '../common/decorators/auth.decorators';
import { ApiZodBody, ApiZodQuery, ApiZodResponse, ZodBody, ZodQuery } from '../common/decorators/zod-api.decorators';
import type { AuthUser } from '../common/security/auth-user';
import { PlaylistsService } from './playlists.service';

const uuid = new ParseUUIDPipe();
const mineQuery = listQuerySchema.extend({ filter: z.enum(['all', 'owned', 'followed', 'collaborative']).default('all') });
type ViewQuery = z.infer<typeof playlistViewQuerySchema>;

@ApiTags('playlists')
@ApiBearerAuth()
@Controller()
export class PlaylistsController {
  constructor(private readonly playlists: PlaylistsService) {}

  @Get('me/playlists')
  @ApiZodQuery(mineQuery)
  @ApiZodResponse(pagedPlaylistsSchema)
  mine(@CurrentUser() user: AuthUser, @ZodQuery(mineQuery) q: z.infer<typeof mineQuery>) {
    return this.playlists.mine(user.id, q);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post(['me/playlists', 'playlists'])
  @ApiZodBody(createPlaylistSchema)
  @ApiZodResponse(playlistSummarySchema)
  create(@CurrentUser() user: AuthUser, @ZodBody(createPlaylistSchema) body: CreatePlaylist) {
    return this.playlists.create(user.id, body);
  }

  /** Ochiq: public/tahririy — hammaga; unlisted/private — egasiga yoki `?token=` bilan. */
  @Public()
  @Get('playlists/:id')
  @ApiZodQuery(playlistViewQuerySchema)
  @ApiZodResponse(playlistDetailSchema)
  detail(@Param('id', uuid) id: string, @ZodQuery(playlistViewQuerySchema) q: ViewQuery, @CurrentUser() user?: AuthUser) {
    return this.playlists.detail(id, user?.id, q);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('playlists/shared/:token')
  @ApiZodResponse(playlistDetailSchema)
  shared(@Param('token') token: string, @ZodQuery(playlistViewQuerySchema) q: ViewQuery, @CurrentUser() user?: AuthUser) {
    return this.playlists.byShareToken(token, user?.id, q);
  }

  @Public()
  @Get('users/:id/playlists')
  @ApiZodResponse(pagedPlaylistsSchema)
  ofUser(@Param('id', uuid) id: string, @ZodQuery(listQuerySchema) q: ListQuery, @CurrentUser() user?: AuthUser) {
    return this.playlists.publicOf(id, user?.id, q);
  }

  @Patch('playlists/:id')
  @ApiZodBody(updatePlaylistSchema)
  @ApiZodResponse(playlistSummarySchema)
  update(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @ZodBody(updatePlaylistSchema) body: UpdatePlaylist) {
    return this.playlists.update(user.id, id, body);
  }

  @Delete('playlists/:id')
  async remove(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    await this.playlists.remove(user.id, id);
    return { deleted: true };
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('playlists/:id/tracks')
  @ApiZodBody(addPlaylistTracksSchema)
  @ApiZodResponse(addPlaylistTracksResultSchema)
  addTracks(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @ZodBody(addPlaylistTracksSchema) body: AddPlaylistTracks) {
    return this.playlists.addTracks(user.id, id, body);
  }

  /** To'liq qayta tartiblash (web klient: `{ trackIds }`). */
  @Put('playlists/:id/tracks')
  @ApiZodBody(reorderPlaylistSchema)
  reorder(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @ZodBody(reorderPlaylistSchema) body: ReorderPlaylist) {
    return this.playlists.reorder(user.id, id, body);
  }

  @Delete('playlists/:id/tracks/:trackId')
  removeTrack(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Param('trackId', uuid) trackId: string) {
    return this.playlists.removeItems(user.id, id, { trackId });
  }

  @Post('playlists/:id/items/remove')
  @ApiZodBody(removePlaylistItemsSchema)
  removeItems(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @ZodBody(removePlaylistItemsSchema) body: { itemIds: string[] }) {
    return this.playlists.removeItems(user.id, id, { itemIds: body.itemIds });
  }

  @Post('playlists/:id/items/move')
  @ApiZodBody(movePlaylistItemSchema)
  move(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @ZodBody(movePlaylistItemSchema) body: MovePlaylistItem) {
    return this.playlists.move(user.id, id, body.itemId, body.position);
  }

  @Put('playlists/:id/cover')
  @ApiZodBody(setCoverSchema)
  @ApiZodResponse(playlistSummarySchema)
  setCover(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @ZodBody(setCoverSchema) body: SetCover) {
    return this.playlists.setCover(user.id, id, body.assetId);
  }

  @Delete('playlists/:id/cover')
  @ApiZodResponse(playlistSummarySchema)
  removeCover(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.playlists.setCover(user.id, id, null);
  }

  /** Ulashish havolasini yangilash (eski havola ishlamay qoladi). */
  @Post('playlists/:id/share-token')
  @ApiZodResponse(playlistSummarySchema)
  rotate(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.playlists.rotateShareToken(user.id, id);
  }

  // ---------- Hamkorlar ----------

  /** Egasi va hamkorlarga (boshqalarga 404). */
  @Get('playlists/:id/collaborators')
  @ApiZodResponse(playlistCollaboratorsSchema)
  collaborators(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.playlists.collaborators(user.id, id);
  }

  /** Taklif havolasi orqali hamkor bo'lish. Token taxmin qilinishiga qarshi qattiq limit. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('playlists/:id/collaborators/join')
  @ApiZodBody(joinPlaylistSchema)
  @ApiZodResponse(playlistSummarySchema)
  join(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @ZodBody(joinPlaylistSchema) body: JoinPlaylist) {
    return this.playlists.joinCollaboration(user.id, id, body.token);
  }

  /** Egasi — istalgan hamkorni chiqaradi; hamkor — o'zini (pleylistdan chiqish). */
  @Delete('playlists/:id/collaborators/:userId')
  removeCollaborator(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string, @Param('userId', uuid) userId: string) {
    return this.playlists.removeCollaborator(user.id, id, userId);
  }

  /** Taklif havolasini yangilash (faqat egasi). */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('playlists/:id/collaborators/invite-token')
  @ApiZodResponse(collabInviteSchema)
  rotateInvite(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.playlists.rotateCollabToken(user.id, id);
  }
}
