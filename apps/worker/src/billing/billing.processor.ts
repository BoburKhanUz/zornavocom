import { Inject, Injectable } from '@nestjs/common';
import { JOBS, type JobPayload } from '@zornavo/shared';
import { PrismaService } from '../../../api/src/prisma/prisma.service';
import { PermanentJobError, errorMessage } from '../common/errors';
import type { JobContext, JobHandlers, QueueProcessor } from '../common/job-runner';
import { QueueService } from '../common/queues';
import { BILLING_ENGINE, BillingEngineMissingError, type BillingEngine } from './billing-engine';

const BATCH = 200;
/** Ogohlantirish: davr tugashidan shuncha kun oldin (bir marta, davr uchun). */
const REMIND_DAYS = 3;

/**
 * billing navbati — vazifa qobig'i. Qaysi obunalarga navbat kelganini worker topadi; pul yechish, holat
 * o'tishlari va premium_until — `BILLING_ENGINE` (API billing servisi). Eslatmalar to'liq shu yerda (bildirishnoma).
 */
@Injectable()
export class BillingProcessor implements QueueProcessor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    @Inject(BILLING_ENGINE) private readonly engine: BillingEngine,
  ) {}

  handlers(): JobHandlers {
    return {
      [JOBS.billingRenewals]: (d, ctx) => this.renewals(d, ctx),
      [JOBS.billingReminders]: (d) => this.reminders(d),
      [JOBS.billingExpire]: (d, ctx) => this.expire(d, ctx),
    };
  }

  private now(d: { now?: string }): Date {
    return d.now ? new Date(d.now) : new Date();
  }

  /** Engine xatolari: ulanmagan → qaytarib bo'lmaydigan (DLQ), bitta obunadagi xato boshqalarini to'xtatmaydi. */
  private async each(ids: string[], fn: (id: string) => Promise<{ status: string }>, ctx: JobContext): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const id of ids) {
      try {
        const r = await fn(id);
        out[r.status] = (out[r.status] ?? 0) + 1;
      } catch (err) {
        if (err instanceof BillingEngineMissingError) throw new PermanentJobError('BILLING_ENGINE_NOT_INTEGRATED', err.message);
        out.error = (out.error ?? 0) + 1;
        ctx.log.error({ subscriptionId: id, err: errorMessage(err) }, 'billing amali muvaffaqiyatsiz');
      }
    }
    return out;
  }

  async renewals(d: JobPayload<typeof JOBS.billingRenewals>, ctx: JobContext): Promise<Record<string, number>> {
    const now = this.now(d);
    const subs = await this.prisma.subscription.findMany({
      where: { status: { in: ['active', 'trialing', 'past_due'] }, autoRenew: true, cancelAtPeriodEnd: false, paymentMethodId: { not: null }, currentPeriodEnd: { lte: now } },
      select: { id: true },
      orderBy: { currentPeriodEnd: 'asc' },
      take: BATCH,
    });
    return this.each(subs.map((s) => s.id), (id) => this.engine.renew(id), ctx);
  }

  async expire(d: JobPayload<typeof JOBS.billingExpire>, ctx: JobContext): Promise<Record<string, number>> {
    const now = this.now(d);
    const subs = await this.prisma.subscription.findMany({
      where: {
        status: { in: ['active', 'trialing', 'past_due', 'canceled'] },
        currentPeriodEnd: { lt: now },
        OR: [{ graceUntil: null }, { graceUntil: { lt: now } }],
        // Avtomatik yangilanadiganlarga renewals navbat beradi (grace tugaguncha).
        AND: [{ OR: [{ autoRenew: false }, { cancelAtPeriodEnd: true }, { status: { in: ['past_due', 'canceled'] } }, { paymentMethodId: null }] }],
      },
      select: { id: true },
      take: BATCH,
    });
    return this.each(subs.map((s) => s.id), (id) => this.engine.expire(id), ctx);
  }

  /** Yangilanmaydigan obunalar: tugashidan REMIND_DAYS kun oldin "obuna tugamoqda" xabari (davr uchun bir marta). */
  async reminders(d: JobPayload<typeof JOBS.billingReminders>): Promise<{ queued: number }> {
    const now = this.now(d);
    const until = new Date(now.getTime() + REMIND_DAYS * 86400_000);
    const subs = await this.prisma.subscription.findMany({
      where: {
        status: { in: ['active', 'trialing'] },
        currentPeriodEnd: { gt: now, lte: until },
        OR: [{ autoRenew: false }, { cancelAtPeriodEnd: true }, { paymentMethodId: null }],
      },
      select: { id: true, userId: true, currentPeriodEnd: true },
      take: 1000,
    });
    await this.queues.addBulk(
      JOBS.createNotification,
      subs.map((s) => {
        const date = s.currentPeriodEnd!.toISOString().slice(0, 10);
        return {
          data: {
            userId: s.userId,
            type: 'subscription' as const,
            titleKey: 'notifications.subscription_expiring',
            params: { date },
            data: { route: '/premium' },
            dedupeKey: `sub-expiring:${s.id}:${date}`,
          },
        };
      }),
    );
    return { queued: subs.length };
  }
}
