import type { Prisma } from '@prisma/client';
import { Errors } from '../common/errors/app-exception';

export interface FeaturedChange {
  /** Sahifasi va qidiruvdagi yozuvi yangilanadigan artistlar (qo'shilgan va olingan). */
  touched: string[];
  from: string | null;
  to: string | null;
}

/**
 * Trekning ishtirokchi (feat.) artistlarini almashtiradi; tartib — massiv tartibi. Faqat ko'rsatish uchun: ishtirokchiga
 * huquq, kabinet yoki daromad ulushi bermaydi (ular `primary` rol, `owner_artist_id` va `track_rights_splits` da).
 * `canUse` — hali faol bo'lmagan artistni qo'shish mumkinmi (trekda oldindan turganlari qayta tekshirilmaydi).
 * O'zgarish bo'lmasa `null`.
 */
export async function replaceFeaturedArtists(
  tx: Prisma.TransactionClient,
  trackId: string,
  artistIds: string[],
  canUse: (artistId: string) => Promise<boolean> = async () => false,
): Promise<FeaturedChange | null> {
  const ids = [...new Set(artistIds)];
  const now = await tx.trackArtist.findMany({
    where: { trackId },
    orderBy: { position: 'asc' },
    include: { artist: { select: { name: true } } },
  });
  if (now.some((a) => a.role !== 'featured' && ids.includes(a.artistId)))
    throw Errors.badRequest('FEATURED_IS_PRIMARY', "Asosiy artist ishtirokchi bo'la olmaydi");
  const old = now.filter((a) => a.role === 'featured');
  if (old.map((a) => a.artistId).join() === ids.join()) return null;
  const names = await assertFeaturedArtists(
    tx,
    ids,
    old.map((a) => a.artistId),
    canUse,
  );
  await tx.trackArtist.deleteMany({ where: { trackId, role: 'featured' } });
  if (ids.length)
    await tx.trackArtist.createMany({
      data: ids.map((artistId, i) => ({
        trackId,
        artistId,
        role: 'featured' as const,
        position: i + 1,
      })),
    });
  return {
    touched: [...new Set([...ids, ...old.map((a) => a.artistId)])],
    from: old.map((a) => a.artist.name).join(', ') || null,
    to: ids.map((x) => names.get(x)).join(', ') || null,
  };
}

/** Artistlar mavjud va ommaviy (faol) ekanini tekshiradi, nomlarini qaytaradi. */
export async function assertFeaturedArtists(
  tx: Prisma.TransactionClient,
  ids: string[],
  already: string[],
  canUse: (artistId: string) => Promise<boolean> = async () => false,
): Promise<Map<string, string>> {
  const found = await tx.artist.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, name: true, status: true },
  });
  const byId = new Map(found.map((a) => [a.id, a]));
  for (const id of ids) {
    const a = byId.get(id);
    if (!a || (a.status !== 'active' && !already.includes(id) && !(await canUse(id))))
      throw Errors.badRequest('FEATURED_NOT_AVAILABLE', 'Ishtirokchi artist topilmadi', {
        artistId: id,
      });
  }
  return new Map(found.map((a) => [a.id, a.name]));
}
