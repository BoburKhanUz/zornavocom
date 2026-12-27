import { Controller, Delete, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  containsQuerySchema,
  containsResultSchema,
  librarySummarySchema,
  listQuerySchema,
  pagedAlbumsSchema,
  pagedArtistsSchema,
  pagedPlaylistsSchema,
  pagedTracksSchema,
  toggleResultSchema,
  type ListQuery,
} from '@zornavo/shared';
import { CurrentUser } from '../common/decorators/auth.decorators';
import { ApiZodQuery, ApiZodResponse, ZodQuery } from '../common/decorators/zod-api.decorators';
import type { AuthUser } from '../common/security/auth-user';
import { PlaylistsService } from '../playlists/playlists.service';
import { PlaysService } from '../plays/plays.service';
import { LibraryService } from './library.service';

const uuid = new ParseUUIDPipe();

/**
 * Kutubxona (`/me/...`). Web va mobil klientlar turli yo'llarni chaqiradi — ikkalasi ham qo'llab-quvvatlanadi:
 * web: `/me/likes/tracks/:id`, `/me/following/artists/:id`, `/me/albums`; mobil: `/me/likes/:trackId`, `/me/follows/:artistId`.
 * Ro'yxatlar doim `{ items, nextCursor }`.
 */
@ApiTags('library')
@ApiBearerAuth()
@Throttle({ default: { limit: 120, ttl: 60_000 } })
@Controller('me')
export class LibraryController {
  constructor(
    private readonly library: LibraryService,
    private readonly playlists: PlaylistsService,
    private readonly plays: PlaysService,
  ) {}

  @Get('library')
  @ApiZodResponse(librarySummarySchema)
  async summary(@CurrentUser() user: AuthUser) {
    const [counts, recent, playlists] = await Promise.all([
      this.library.counts(user.id),
      this.plays.history(user.id, { limit: 10 }),
      this.playlists.mine(user.id, { limit: 20 }),
    ]);
    return { counts, recentlyPlayed: recent.items, playlists: playlists.items };
  }

  // ---------- Trek layklari ----------
  @Get('likes')
  @ApiZodQuery(listQuerySchema)
  @ApiZodResponse(pagedTracksSchema)
  likes(@CurrentUser() user: AuthUser, @ZodQuery(listQuerySchema) q: ListQuery) {
    return this.library.likedTracks(user.id, q);
  }

  @Get('likes/tracks')
  @ApiZodQuery(listQuerySchema)
  @ApiZodResponse(pagedTracksSchema)
  likedTracks(@CurrentUser() user: AuthUser, @ZodQuery(listQuerySchema) q: ListQuery) {
    return this.library.likedTracks(user.id, q);
  }

  @Get('likes/contains')
  @ApiZodResponse(containsResultSchema)
  likesContain(@CurrentUser() user: AuthUser, @ZodQuery(containsQuerySchema) q: { ids: string[] }) {
    return this.library.containsTracks(user.id, q.ids);
  }

  @Put('likes/tracks/:id')
  @ApiZodResponse(toggleResultSchema)
  likeTrack(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.library.likeTrack(user.id, id, true);
  }

  @Delete('likes/tracks/:id')
  @ApiZodResponse(toggleResultSchema)
  unlikeTrack(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.library.likeTrack(user.id, id, false);
  }

  @Put('likes/:trackId')
  @ApiZodResponse(toggleResultSchema)
  likeTrackShort(@CurrentUser() user: AuthUser, @Param('trackId', uuid) id: string) {
    return this.library.likeTrack(user.id, id, true);
  }

  @Delete('likes/:trackId')
  @ApiZodResponse(toggleResultSchema)
  unlikeTrackShort(@CurrentUser() user: AuthUser, @Param('trackId', uuid) id: string) {
    return this.library.likeTrack(user.id, id, false);
  }

  // ---------- Saqlangan albomlar ----------
  @Get('albums')
  @ApiZodQuery(listQuerySchema)
  @ApiZodResponse(pagedAlbumsSchema)
  albums(@CurrentUser() user: AuthUser, @ZodQuery(listQuerySchema) q: ListQuery) {
    return this.library.savedAlbums(user.id, q);
  }

  @Get('likes/albums')
  @ApiZodQuery(listQuerySchema)
  @ApiZodResponse(pagedAlbumsSchema)
  likedAlbums(@CurrentUser() user: AuthUser, @ZodQuery(listQuerySchema) q: ListQuery) {
    return this.library.savedAlbums(user.id, q);
  }

  @Put(['albums/:id', 'likes/albums/:id'])
  @ApiZodResponse(toggleResultSchema)
  saveAlbum(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.library.likeAlbum(user.id, id, true);
  }

  @Delete(['albums/:id', 'likes/albums/:id'])
  @ApiZodResponse(toggleResultSchema)
  unsaveAlbum(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.library.likeAlbum(user.id, id, false);
  }

  // ---------- Artist obunalari ----------
  @Get(['follows', 'following/artists'])
  @ApiZodQuery(listQuerySchema)
  @ApiZodResponse(pagedArtistsSchema)
  followedArtists(@CurrentUser() user: AuthUser, @ZodQuery(listQuerySchema) q: ListQuery) {
    return this.library.followedArtists(user.id, q);
  }

  @Get('following/artists/contains')
  @ApiZodResponse(containsResultSchema)
  followsContain(
    @CurrentUser() user: AuthUser,
    @ZodQuery(containsQuerySchema) q: { ids: string[] },
  ) {
    return this.library.containsArtists(user.id, q.ids);
  }

  @Put(['follows/:id', 'following/artists/:id'])
  @ApiZodResponse(toggleResultSchema)
  follow(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.library.followArtist(user.id, id, true);
  }

  @Delete(['follows/:id', 'following/artists/:id'])
  @ApiZodResponse(toggleResultSchema)
  unfollow(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.library.followArtist(user.id, id, false);
  }

  // ---------- Pleylist obunalari ----------
  @Get('following/playlists')
  @ApiZodQuery(listQuerySchema)
  @ApiZodResponse(pagedPlaylistsSchema)
  followedPlaylists(@CurrentUser() user: AuthUser, @ZodQuery(listQuerySchema) q: ListQuery) {
    return this.playlists.mine(user.id, { ...q, filter: 'followed' });
  }

  @Put('following/playlists/:id')
  @ApiZodResponse(toggleResultSchema)
  followPlaylist(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.library.followPlaylist(user.id, id, true);
  }

  @Delete('following/playlists/:id')
  @ApiZodResponse(toggleResultSchema)
  unfollowPlaylist(@CurrentUser() user: AuthUser, @Param('id', uuid) id: string) {
    return this.library.followPlaylist(user.id, id, false);
  }
}
