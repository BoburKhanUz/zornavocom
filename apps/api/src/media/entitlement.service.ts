import { Injectable } from '@nestjs/common';
import type { AudioQuality } from '@prisma/client';
import { AUDIO_QUALITIES } from '@zornavo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

/** Foydalanuvchi huquqlari: Premium, maksimal sifat, offline. "Hamma bepul" rejimida Premium imkoniyatlari hammaga. */
@Injectable()
export class EntitlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async isPremium(userId: string): Promise<boolean> {
    if (await this.settings.get('all_free_mode')) return true;
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { premiumUntil: true } });
    return Boolean(u?.premiumUntil && u.premiumUntil > new Date());
  }

  async maxQuality(userId: string): Promise<AudioQuality> {
    return (await this.isPremium(userId)) ? this.settings.get('premium_max_quality') : this.settings.get('free_max_quality');
  }

  allows(max: AudioQuality, requested: AudioQuality): boolean {
    return AUDIO_QUALITIES.indexOf(requested) <= AUDIO_QUALITIES.indexOf(max);
  }
}
