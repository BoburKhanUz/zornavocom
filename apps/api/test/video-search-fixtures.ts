import type { PrismaService } from '../src/prisma/prisma.service';
import type { Catalog } from './discovery-fixtures';

export interface VideoCatalog {
  clip: string; // "Oʻzbegim (klip)" — Shahzoda, t1 treki
  live: string; // "Jonli ijro" — Shahzoda (treksiz)
  explicit: string; // "Koʻcha klip" — Rapper, explicit
  kz: string; // t7 (faqat KZ) treki klipi — UZ'da ko'rinmaydi
  draft: string; // qoralama — indeksga kirmaydi
  future: string; // reliz vaqti kelmagan
}

/** Qidiruv testlari uchun klip/videolar (W34): ko'rinish qoidalari (hudud, explicit, holat, reliz vaqti) bilan. */
export async function seedVideos(prisma: PrismaService, c: Catalog): Promise<VideoCatalog> {
  let n = 0;
  const video = async (title: string, artistId: string, data: Record<string, unknown> = {}) =>
    (
      await prisma.video.create({
        data: {
          slug: `vs-${++n}-${Date.now().toString(36)}`,
          title,
          source: 'youtube',
          youtubeVideoId: `yt${String(n).padStart(9, '0')}`,
          status: 'published',
          publishedAt: new Date(),
          rightsHolderType: 'artist',
          ownerArtistId: artistId,
          artists: { create: { artistId } },
          ...data,
        },
      })
    ).id;
  return {
    clip: await video('Oʻzbegim (klip)', c.shahzoda, { trackId: c.t1, viewCount: 5000n }),
    live: await video('Jonli ijro', c.shahzoda, { viewCount: 100n }),
    explicit: await video('Koʻcha klip', c.rapper, { explicit: true, trackId: c.t3 }),
    kz: await video('Faqat klip', c.yulduz, { trackId: c.t7 }),
    draft: await video('Qoralama klip', c.shahzoda, { status: 'draft', publishedAt: null }),
    future: await video('Ertangi klip', c.shahzoda, {
      releaseAt: new Date(Date.now() + 5 * 86_400_000),
    }),
  };
}
