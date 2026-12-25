import { Injectable } from '@nestjs/common';
import type { DislikesPage } from '@zornavo/shared';
import { Errors } from '../../common/errors/app-exception';
import { CatalogReadService } from '../../discovery/common/catalog-read.service';
import type { Viewer } from '../../discovery/common/viewer';
import { PrismaService } from '../../prisma/prisma.service';

/** Kursor: `<createdAt ISO>|<trackId>` (base64url). */
const encodeCursor = (at: Date, trackId: string) =>
  Buffer.from(`${at.toISOString()}|${trackId}`).toString('base64url');
function decodeCursor(c: string | undefined): { at: Date; trackId: string } | null {
  if (!c) return null;
  const [iso, trackId] = Buffer.from(c, 'base64url').toString().split('|');
  const at = new Date(iso ?? '');
  if (Number.isNaN(at.getTime()) || !/^[0-9a-f-]{36}$/i.test(trackId ?? ''))
    throw Errors.badRequest('VALIDATION_ERROR', "Kursor noto'g'ri");
  return { at, trackId: trackId! };
}

/**
 * Doimiy "yoqmadi" ro'yxati (`user_track_dislikes`). Oqim, radio va "siz uchun"/Discover Weekly shu ro'yxatdagi
 * treklarni chiqaradi. Faqat egasi ko'radi/o'zgartiradi (kalitda userId — IDOR yo'q).
 */
@Injectable()
export class DislikesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly read: CatalogReadService,
  ) {}

  async ids(userId: string): Promise<Set<string>> {
    const rows = await this.prisma.userTrackDislike.findMany({
      where: { userId },
      select: { trackId: true },
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    return new Set(rows.map((r) => r.trackId));
  }

  async add(userId: string, trackId: string, source: 'oqim' | 'menu'): Promise<void> {
    const exists = await this.prisma.track.count({ where: { id: trackId, deletedAt: null } });
    if (!exists) throw Errors.notFound('Trek topilmadi', 'TRACK_NOT_FOUND');
    await this.prisma.userTrackDislike.upsert({
      where: { userId_trackId: { userId, trackId } },
      create: { userId, trackId, source },
      update: {},
    });
  }

  async remove(userId: string, trackId: string): Promise<{ removed: boolean }> {
    const r = await this.prisma.userTrackDislike.deleteMany({ where: { userId, trackId } });
    return { removed: r.count > 0 };
  }

  async list(
    viewer: Viewer & { userId: string },
    q: { cursor?: string; limit: number },
  ): Promise<DislikesPage> {
    const after = decodeCursor(q.cursor);
    const rows = await this.prisma.userTrackDislike.findMany({
      where: {
        userId: viewer.userId,
        ...(after
          ? {
              OR: [
                { createdAt: { lt: after.at } },
                { createdAt: after.at, trackId: { lt: after.trackId } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { trackId: 'desc' }],
      take: q.limit + 1,
    });
    const page = rows.slice(0, q.limit);
    // Ko'rinmaydigan (olib tashlangan/hududda yopiq) treklar ro'yxatda ko'rsatilmaydi, lekin istisno sifatida qoladi.
    const tracks = new Map(
      (
        await this.read.tracksByIds(
          page.map((r) => r.trackId),
          { ...viewer, hideExplicit: false },
        )
      ).map((t) => [t.id, t]),
    );
    const last = page[page.length - 1];
    return {
      items: page.flatMap((r) => {
        const track = tracks.get(r.trackId);
        return track ? [{ track, createdAt: r.createdAt.toISOString() }] : [];
      }),
      nextCursor: rows.length > q.limit && last ? encodeCursor(last.createdAt, last.trackId) : null,
    };
  }
}
