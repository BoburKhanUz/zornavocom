import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { DISCOVERY_CACHE_TAGS, type TrackOqimTags, type TrackOqimTagsView } from '@zornavo/shared';
import { Errors } from '../../common/errors/app-exception';
import { DiscoveryCacheService } from '../../discovery/common/discovery-cache.service';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Trek kayfiyat (`track_moods`) va faoliyat (`track_activities`) teglari. Muharrir (admin) va artist (studio reliz
 * ustasi, trek qadami — ixtiyoriy) belgilaydi; oqim filtrlari va kayfiyat sahifalari shu teglardan foydalanadi.
 */
@Injectable()
export class OqimTagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: DiscoveryCacheService,
  ) {}

  async view(trackId: string): Promise<TrackOqimTagsView> {
    const t = await this.prisma.track.findFirst({
      where: { id: trackId, deletedAt: null },
      select: {
        moods: { select: { moodId: true } },
        activities: { select: { activity: true } },
        audioFeatures: true,
      },
    });
    if (!t) throw Errors.notFound('Trek topilmadi', 'TRACK_NOT_FOUND');
    const f = t.audioFeatures;
    return {
      moodIds: t.moods.map((m) => m.moodId),
      activities: t.activities.map((a) => a.activity) as TrackOqimTags['activities'],
      features: f
        ? {
            tempoBpm: f.tempoBpm,
            energy: f.energy,
            loudnessLufs: f.loudnessLufs,
            dynamicRangeDb: f.dynamicRangeDb,
            speechHint: f.speechHint,
            instrumentalHint: f.instrumentalHint,
            computedAt: f.computedAt.toISOString(),
          }
        : null,
    };
  }

  /** Teglarni to'liq almashtiradi (tranzaksiya ichida ham chaqirish mumkin). */
  async set(
    trackId: string,
    tags: Partial<TrackOqimTags>,
    source: 'artist' | 'editorial',
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    if (!(await tx.track.count({ where: { id: trackId, deletedAt: null } })))
      throw Errors.notFound('Trek topilmadi', 'TRACK_NOT_FOUND');
    if (tags.moodIds !== undefined) {
      const ids = [...new Set(tags.moodIds)];
      if (
        ids.length &&
        (await tx.mood.count({ where: { id: { in: ids }, isActive: true } })) !== ids.length
      ) {
        throw Errors.badRequest('MOOD_NOT_FOUND', 'Kayfiyat topilmadi');
      }
      await tx.trackMood.deleteMany({ where: { trackId } });
      if (ids.length)
        await tx.trackMood.createMany({ data: ids.map((moodId) => ({ trackId, moodId })) });
    }
    if (tags.activities !== undefined) {
      await tx.trackActivity.deleteMany({ where: { trackId } });
      const acts = [...new Set(tags.activities)];
      if (acts.length)
        await tx.trackActivity.createMany({
          data: acts.map((activity) => ({ trackId, activity, source })),
        });
    }
    if (tx === this.prisma)
      await this.cache.invalidate([DISCOVERY_CACHE_TAGS.catalog]).catch(() => undefined);
  }
}
