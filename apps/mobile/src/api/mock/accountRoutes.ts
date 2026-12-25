import type { UserMe } from '@zornavo/shared';
import type { TransportRequest, TransportResponse } from '../client';

/** Pleylistning tahrirlanadigan maydonlari (mock). */
export interface MockPlaylistMeta {
  description: string | null;
  visibility: 'public' | 'unlisted' | 'private';
  coverUrl: string | null;
  shareToken: string;
}

type MockPlaylist = { id: string; userId: string; title: string; trackIds: string[] };
interface Ctx {
  users: Map<string, UserMe>;
  playlists: Map<string, MockPlaylist>;
  now: () => number;
  /** Server'dagi `playlistSummary` (bu moduldagi `summaryExtra` bilan birga). */
  summary: (p: MockPlaylist) => unknown;
}

const json = (status: number, body: unknown): TransportResponse => ({ status, body });
const error = (statusCode: number, code: string, message: string) =>
  json(statusCode, { statusCode, code, message });
const shareToken = () =>
  Array.from(
    { length: 22 },
    () =>
      'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 56)],
  ).join('');

/**
 * Mock server kengaytmasi: avatar, rasm yuklash va pleylist tahriri (`PATCH /playlists/:id`, muqova, maxfiy havola).
 * Yuklangan rasm — qurilmadagi lokal URI (mock `complete` so'rovida `mockUri`).
 */
export function createAccountRoutes(ctx: Ctx) {
  const uploads = new Map<string, { userId: string; uri: string | null; usage: string }>();
  const meta = new Map<string, MockPlaylistMeta>();
  let seq = 0;
  const metaOf = (id: string): MockPlaylistMeta => {
    let m = meta.get(id);
    if (!m) {
      m = { description: null, visibility: 'private', coverUrl: null, shareToken: shareToken() };
      meta.set(id, m);
    }
    return m;
  };

  /** `playlistSummary` ga qo'shiladigan maydonlar (mock'da pleylistni faqat egasi ko'radi). */
  const summaryExtra = (id: string) => {
    const m = metaOf(id);
    return {
      description: m.description,
      visibility: m.visibility,
      isPublic: m.visibility === 'public',
      shareToken: m.shareToken,
      isOwner: true,
      ...(m.coverUrl ? { coverUrl: m.coverUrl } : {}),
    };
  };

  function handle(
    route: string,
    id: string,
    req: TransportRequest,
    userId: string | null,
    body: Record<string, unknown>,
  ): TransportResponse | null {
    switch (route) {
      case 'POST /media/uploads': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const usage = String(body.usage ?? '');
        if (!['avatar', 'playlist_cover'].includes(usage))
          return error(400, 'VALIDATION_ERROR', 'usage');
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(String(body.contentType)))
          return error(400, 'UNSUPPORTED_CONTENT_TYPE', 'type');
        if (Number(body.sizeBytes) > 10 * 1024 * 1024) return error(400, 'FILE_TOO_LARGE', 'size');
        const assetId = `00000000-0000-4000-a000-${String(++seq).padStart(12, '0')}`;
        uploads.set(assetId, { userId, uri: null, usage });
        return json(201, {
          assetId,
          uploadUrl: `mock://upload/${assetId}`,
          method: 'PUT',
          headers: {},
          expiresAt: new Date(ctx.now() + 600_000).toISOString(),
        });
      }
      case 'POST /media/uploads/:id/complete': {
        const u = uploads.get(id);
        if (!userId || !u || u.userId !== userId) return error(404, 'NOT_FOUND', 'Asset');
        u.uri = typeof body.mockUri === 'string' ? body.mockUri : null;
        return json(200, { id, status: 'ready' });
      }
      case 'PUT /me/avatar':
      case 'DELETE /me/avatar': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        let avatarUrl: string | null = null;
        if (route === 'PUT /me/avatar') {
          const u = uploads.get(String(body.assetId));
          if (!u || u.userId !== userId || u.usage !== 'avatar')
            return error(400, 'INVALID_AVATAR_ASSET', 'Asset');
          avatarUrl = u.uri;
        }
        const next = { ...ctx.users.get(userId)!, avatarUrl };
        ctx.users.set(userId, next);
        return json(200, next);
      }
      case 'PATCH /playlists/:id':
      case 'PUT /playlists/:id/cover':
      case 'DELETE /playlists/:id/cover':
      case 'POST /playlists/:id/share-token': {
        if (!userId) return error(401, 'TOKEN_EXPIRED', 'Unauthorized');
        const p = ctx.playlists.get(id);
        if (!p || p.userId !== userId) return error(404, 'NOT_FOUND', 'Playlist not found');
        const m = metaOf(id);
        if (route === 'PATCH /playlists/:id') {
          if (typeof body.title === 'string') {
            const title = body.title.trim();
            if (!title) return error(400, 'VALIDATION_ERROR', 'title');
            p.title = title.slice(0, 200);
          }
          if (body.description !== undefined)
            m.description =
              typeof body.description === 'string' && body.description.trim()
                ? body.description.trim().slice(0, 1000)
                : null;
          if (
            body.visibility === 'public' ||
            body.visibility === 'unlisted' ||
            body.visibility === 'private'
          )
            m.visibility = body.visibility;
        } else if (route === 'PUT /playlists/:id/cover') {
          const u = uploads.get(String(body.assetId));
          if (!u || u.userId !== userId || u.usage !== 'playlist_cover')
            return error(400, 'INVALID_COVER_ASSET', 'Asset');
          m.coverUrl = u.uri;
        } else if (route === 'DELETE /playlists/:id/cover') m.coverUrl = null;
        else m.shareToken = shareToken();
        return json(200, ctx.summary(p));
      }
      default:
        return null;
    }
  }

  return { handle, summaryExtra, forget: (id: string) => meta.delete(id) };
}
