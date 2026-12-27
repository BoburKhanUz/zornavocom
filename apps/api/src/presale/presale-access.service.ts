import { Injectable } from '@nestjs/common';
import type { PresaleStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Premyeradan oldingi tinglashga sabab. `null` — ruxsat yo'q. */
export type EarlyAccessReason = 'released' | 'presale_buyer' | 'premium_early_access' | 'team';

/** Presale "himoyalangan" holatlari: premyeradan oldin kalit tokeni, qisqa URL TTL, qurilmalar limiti qo'llanadi. */
const PROTECTED: PresaleStatus[] = ['pending_review', 'approved', 'live'];

export interface TrackGate {
  trackId: string;
  status: string;
  released: boolean;
  releaseAt: Date | null;
  earlyAccessAt: Date | null;
  presale: { id: string; albumId: string; status: PresaleStatus; premiereAt: Date } | null;
  artistIds: string[];
  labelIds: string[];
}

/**
 * Premyeradan oldin kim tinglay oladi — yagona joy (pleyer `tracks/:id/stream` va AES kalit `media/keys/:id`
 * bir xil qoidadan foydalanadi):
 * - reliz chiqqan (published, releaseAt o'tgan) — hamma (boshqa cheklovlar: hudud, 18+, sifat — o'z joyida);
 * - presale xaridori (`presale_purchases.status = paid`, relizning istalgan treki);
 * - Premium erta kirish oynasi (`earlyAccessAt <= now`; tasdiqlangan reliz `scheduled` holatida turadi — avval
 *   pleyer faqat `published` ni qabul qilgani uchun erta kirish amalda ishlamasdi, kalit esa 404 qaytarardi);
 * - artist/leybl jamoasi (o'z relizini tekshirish uchun).
 * Boshqa modullarga yengil bog'liqlik: faqat Prisma (global modul).
 */
@Injectable()
export class PresaleAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async gate(trackId: string, now = new Date()): Promise<TrackGate | null> {
    const t = await this.prisma.track.findFirst({
      where: { id: trackId, deletedAt: null, status: { in: ['published', 'scheduled'] } },
      select: {
        id: true,
        status: true,
        releaseAt: true,
        earlyAccessAt: true,
        ownerArtistId: true,
        ownerLabelId: true,
        artists: { where: { role: 'primary' }, select: { artistId: true } },
        releaseTracks: {
          select: {
            album: {
              select: {
                id: true,
                status: true,
                releaseAt: true,
                ownerArtistId: true,
                ownerLabelId: true,
                deletedAt: true,
                presale: { select: { id: true, status: true, premiereAt: true } },
              },
            },
          },
        },
      },
    });
    if (!t) return null;
    const albums = t.releaseTracks.map((r) => r.album).filter((a) => !a.deletedAt);
    const presaleAlbum = albums.find((a) => a.presale);
    const releaseAt = t.releaseAt ?? albums.find((a) => a.releaseAt)?.releaseAt ?? null;
    const released = t.status === 'published' && (!releaseAt || releaseAt <= now);
    return {
      trackId: t.id,
      status: t.status,
      released,
      releaseAt,
      earlyAccessAt: t.earlyAccessAt,
      presale: presaleAlbum?.presale ? { ...presaleAlbum.presale, albumId: presaleAlbum.id } : null,
      artistIds: [
        ...new Set(
          [
            t.ownerArtistId,
            ...t.artists.map((a) => a.artistId),
            ...albums.map((a) => a.ownerArtistId),
          ].filter((x): x is string => Boolean(x)),
        ),
      ],
      labelIds: [
        ...new Set(
          [t.ownerLabelId, ...albums.map((a) => a.ownerLabelId)].filter((x): x is string =>
            Boolean(x),
          ),
        ),
      ],
    };
  }

  /** Premyeradan oldingi presale treki (kalit tokeni, qisqa TTL, qurilmalar limiti). */
  isProtected(gate: TrackGate): boolean {
    return !gate.released && Boolean(gate.presale && PROTECTED.includes(gate.presale.status));
  }

  async isTeam(userId: string, artistIds: string[], labelIds: string[]): Promise<boolean> {
    if (!artistIds.length && !labelIds.length) return false;
    const [a, l] = await Promise.all([
      artistIds.length
        ? this.prisma.artistMember.count({ where: { userId, artistId: { in: artistIds } } })
        : 0,
      labelIds.length
        ? this.prisma.labelMember.count({ where: { userId, labelId: { in: labelIds } } })
        : 0,
    ]);
    return a + l > 0;
  }

  async hasPurchase(userId: string, presaleId: string): Promise<boolean> {
    return (
      (await this.prisma.presalePurchase.count({ where: { presaleId, userId, status: 'paid' } })) >
      0
    );
  }

  /** Foydalanuvchi trekni hozir tinglay oladimi va nima sababdan. */
  async access(
    userId: string | null,
    gate: TrackGate,
    premium: boolean,
    now = new Date(),
  ): Promise<EarlyAccessReason | null> {
    if (gate.released) return 'released';
    if (!userId) return null;
    if (
      gate.presale &&
      gate.presale.status !== 'cancelled' &&
      (await this.hasPurchase(userId, gate.presale.id))
    )
      return 'presale_buyer';
    if (premium && gate.earlyAccessAt && gate.earlyAccessAt <= now) return 'premium_early_access';
    if (await this.isTeam(userId, gate.artistIds, gate.labelIds)) return 'team';
    return null;
  }
}
