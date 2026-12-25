import { Injectable, Logger } from '@nestjs/common';
import { JOBS, LEGAL_NOTICE_SETTING } from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { QueueProducer } from '../queues/queue-producer.service';
import { SettingsService } from '../settings/settings.service';
import { versionsToRetire } from './legal-versions';

const DAY_MS = 86_400_000;

/**
 * "Elektron tijorat to'g'risida"gi Qonun, 13²-modda (ZRU-1173, 12.12.2026 dan): foydalanish qoidalari/oferta
 * o'zgarishi kamida 30 kun oldin e'lon qilinadi. Shablonning birinchi versiyasidan boshqa har bir yangi versiya
 * uchun `effectiveAt ≥ publishedAt + N kun` (N — `legal_change_notice_days`, standart 30). `effectiveAt`
 * berilmasa — aynan shu minimal sana. Chop etilgach foydalanuvchilarga bildirishnoma navbat orqali bo'laklab.
 */
@Injectable()
export class LegalPublishPolicy {
  private readonly logger = new Logger(LegalPublishPolicy.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly queue: QueueProducer,
  ) {}

  async plan(templateId: string, versionId: string, requested: string | undefined, now: Date) {
    const versions = await this.prisma.contractVersion.findMany({
      where: { templateId },
      select: { id: true, version: true, status: true, publishedAt: true, effectiveAt: true },
    });
    const first = !versions.some(
      (v) => v.id !== versionId && v.status !== 'draft' && v.publishedAt,
    );
    let effectiveAt: Date;
    let noticeDays = 0;
    if (first) {
      effectiveAt = requested ? new Date(requested) : now;
    } else {
      noticeDays = await this.settings.get(LEGAL_NOTICE_SETTING);
      const min = new Date(now.getTime() + noticeDays * DAY_MS);
      if (requested && new Date(requested).getTime() < min.getTime()) {
        throw Errors.badRequest(
          'LEGAL_NOTICE_PERIOD',
          `Yangi versiya kamida ${noticeDays} kundan keyin kuchga kirishi kerak (Elektron tijorat to'g'risidagi Qonun, 13²-modda)`,
          {
            noticeDays,
            minEffectiveAt: min.toISOString(),
          },
        );
      }
      effectiveAt = requested ? new Date(requested) : min;
    }
    return {
      first,
      effectiveAt,
      noticeDays,
      retire: versionsToRetire(versions, versionId, effectiveAt, now),
    };
  }

  /** Birinchi versiya emas — foydalanuvchilarni xabardor qilish (vazifa bo'laklab, idempotent jobId). */
  async afterPublish(versionId: string, first: boolean): Promise<boolean> {
    if (first) return false;
    try {
      await this.queue.add(JOBS.legalChangeNotify, { versionId, afterUserId: null });
      return true;
    } catch (err) {
      this.logger.error({ err, versionId }, "legal-change-notify navbatga qo'yilmadi");
      return false;
    }
  }
}
