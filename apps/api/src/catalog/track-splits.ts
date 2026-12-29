import type { Prisma } from '@prisma/client';

export interface SplitInput {
  holderType: 'artist' | 'label';
  artistId?: string;
  labelId?: string;
  shareBps: number;
}

/**
 * Trekning amaldagi daromad ulushlarini almashtiradi (append-only: eskilari yopiladi, o'tgan ijrolar puli o'zgarmaydi).
 * Bo'sh ro'yxat — bo'linish yo'q, hammasi huquq egasiga. Yig'indi 10000 ekanini chaqiruvchi tekshiradi.
 */
export async function replaceTrackSplits(
  tx: Prisma.TransactionClient,
  trackId: string,
  splits: SplitInput[],
): Promise<void> {
  // Bir vaqtdagi ikki saqlash ikkita ochiq to'plam qoldirmasin (yig'indi 20000 bo'lib, royalti hisobi to'xtardi).
  await tx.$queryRaw`SELECT id FROM tracks WHERE id = ${trackId}::uuid FOR UPDATE`;
  const now = new Date();
  const open = await tx.trackRightsSplit.findMany({ where: { trackId, validTo: null } });
  for (const s of open) {
    // Bir xil millisekundda yaratilgan oynani yopib bo'lmaydi (valid_to > valid_from); bunday holatda 1 ms keyin.
    const closeAt = s.validFrom >= now ? new Date(s.validFrom.getTime() + 1) : now;
    await tx.trackRightsSplit.update({ where: { id: s.id }, data: { validTo: closeAt } });
  }
  if (!splits.length) return;
  const validFrom = open.reduce(
    (max, s) => (s.validFrom >= max ? new Date(s.validFrom.getTime() + 1) : max),
    now,
  );
  await tx.trackRightsSplit.createMany({
    data: splits.map((s) => ({
      trackId,
      holderType: s.holderType,
      artistId: s.artistId ?? null,
      labelId: s.labelId ?? null,
      shareBps: s.shareBps,
      validFrom,
    })),
  });
}
