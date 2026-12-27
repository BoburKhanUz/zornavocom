import { Inject, Injectable, Logger, Module } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import Redis from 'ioredis';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';

const DAY_MS = 86_400_000;
/** BillingEntitlementService keshi kaliti (bir xil format — sinov boshlanganda kesh tozalanadi). */
export const entitlementCacheKey = (userId: string) => `billing:ent:v1:${userId}`;

export const WELCOME_TRIAL_NOTIFICATIONS = {
  started: 'notifications.billing.welcome_trial_started',
  ending: 'notifications.billing.welcome_trial_ending',
  ended: 'notifications.billing.welcome_trial_ended',
} as const;

/**
 * Xush kelibsiz Premium sinovi (`welcome_trial_days`, standart 30; 0 — o'chiq). Karta talab qilinmaydi, obuna
 * yaratilmaydi: `users.welcome_trial_*` ustunlari va keshlangan `users.premium_until` qo'yiladi — shuning uchun
 * ijro (sifat, skip, reklama, offline, oqim) tekshiruvlari o'zgarishsiz Premium beradi; muddat tugagach o'zi bepulga tushadi.
 *
 * Qachon beriladi: foydalanuvchi profili/huquqlari birinchi marta so'ralganda (`GET /me`, `GET /player/entitlements`,
 * `GET /billing/me`) — `all_free_mode` o'chiq bo'lsa. "Hamma bepul" davrida ro'yxatdan o'tganlar sinovni Premium
 * yoqilgandan keyin oladi (sinov soati bepul davrda behuda ketmaydi).
 *
 * Bir marta: `welcome_trial_started_at` bir marta yoziladi. Avval obunasi (yoki obuna sinovi) bo'lgan foydalanuvchi
 * yangi emas — sinov berilmaydi; `billing_trial_once_per_user` yoqilgan bo'lsa xush kelibsiz sinovdan keyin
 * checkout'dagi tarif sinovi ham berilmaydi (`CheckoutService.trialAvailable`).
 */
@Injectable()
export class WelcomeTrialService {
  private readonly logger = new Logger(WelcomeTrialService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Sinovni (shartlar bajarilsa) boshlaydi. Natija: tugash vaqti (yangi yoki mavjud faol sinov) yoki null. */
  async ensure(userId: string, now = new Date()): Promise<Date | null> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { welcomeTrialStartedAt: true, welcomeTrialEndsAt: true, deletedAt: true },
    });
    if (!u || u.deletedAt) return null;
    if (u.welcomeTrialStartedAt)
      return u.welcomeTrialEndsAt && u.welcomeTrialEndsAt > now ? u.welcomeTrialEndsAt : null;
    const days = await this.settings.get('welcome_trial_days');
    if (days <= 0 || (await this.settings.get('all_free_mode'))) return null;
    // Yangi foydalanuvchi emas (obunasi bo'lgan/bor) — sinov yo'q.
    if ((await this.prisma.subscription.count({ where: { userId } })) > 0) return null;
    if (await this.prisma.subscriptionMember.count({ where: { userId } })) return null;

    const endsAt = new Date(now.getTime() + days * DAY_MS);
    const r = await this.prisma.user.updateMany({
      where: { id: userId, welcomeTrialStartedAt: null },
      data: { welcomeTrialStartedAt: now, welcomeTrialEndsAt: endsAt, premiumUntil: endsAt },
    });
    if (r.count !== 1) return null; // parallel so'rov boshlab qo'ydi
    await this.redis.del(entitlementCacheKey(userId)).catch(() => undefined);
    await this.notifications
      .notify(userId, {
        type: 'subscription',
        titleKey: WELCOME_TRIAL_NOTIFICATIONS.started,
        params: { days, until: endsAt.toISOString() },
        data: { link: '/premium' },
        dedupeKey: `welcome-trial:${userId}:started`,
      })
      .catch((err) => this.logger.warn({ err, userId }, 'Sinov bildirishnomasi yuborilmadi'));
    return endsAt;
  }

  /**
   * Eslatmalar (worker `billing.sweep`): tugashidan `welcome_trial_reminder_days` (standart 3 va 1) kun oldin va
   * tugaganda — har biri bir marta (deterministik bildirishnoma id). Faol obunasi bor foydalanuvchiga yuborilmaydi.
   */
  async sweep(now = new Date(), limit = 500): Promise<{ reminders: number; ended: number }> {
    const res = { reminders: 0, ended: 0 };
    const reminderDays = [...new Set(await this.settings.get('welcome_trial_reminder_days'))].sort(
      (a, b) => a - b,
    );
    const maxDays = reminderDays.at(-1) ?? 0;
    if (maxDays > 0) {
      const soon = await this.prisma.user.findMany({
        where: {
          deletedAt: null,
          welcomeTrialEndsAt: { gt: now, lte: new Date(now.getTime() + maxDays * DAY_MS) },
        },
        select: { id: true, welcomeTrialEndsAt: true, premiumUntil: true },
        take: limit,
      });
      for (const u of soon) {
        const end = u.welcomeTrialEndsAt!;
        if (u.premiumUntil && u.premiumUntil > end) continue; // obuna sotib olgan
        const left = end.getTime() - now.getTime();
        // Eng kichik mos oraliq: 3 kunlik eslatma o'tkazib yuborilgan bo'lsa (masalan 2 kunlik sinov) faqat 1 kunligi.
        const d = reminderDays.find((x) => left <= x * DAY_MS);
        if (!d) continue;
        await this.notifications.notify(u.id, {
          type: 'subscription',
          titleKey: WELCOME_TRIAL_NOTIFICATIONS.ending,
          params: { days: Math.max(1, Math.ceil(left / DAY_MS)), until: end.toISOString() },
          data: { link: '/premium' },
          dedupeKey: `welcome-trial:${u.id}:ending:${end.toISOString()}:${d}`,
        });
        res.reminders++;
      }
    }
    const ended = await this.prisma.user.findMany({
      where: {
        deletedAt: null,
        welcomeTrialEndsAt: { lte: now, gt: new Date(now.getTime() - 2 * DAY_MS) },
      },
      select: { id: true, welcomeTrialEndsAt: true, premiumUntil: true },
      take: limit,
    });
    for (const u of ended) {
      if (u.premiumUntil && u.premiumUntil > now) continue;
      await this.notifications.notify(u.id, {
        type: 'subscription',
        titleKey: WELCOME_TRIAL_NOTIFICATIONS.ended,
        params: { until: u.welcomeTrialEndsAt!.toISOString() },
        data: { link: '/premium' },
        dedupeKey: `welcome-trial:${u.id}:ended:${u.welcomeTrialEndsAt!.toISOString()}`,
      });
      res.ended++;
    }
    return res;
  }
}

/**
 * Obuna tugaganda (`premium_until = null`) foydalanuvchining xush kelibsiz sinovi hali davom etsa — Premium sinov
 * oxirigacha qaytariladi (sinov paytida obuna olib, keyin bekor qilgan foydalanuvchi sinov kunlarini yo'qotmaydi).
 */
export async function restoreWelcomeTrialPremium(
  tx: Prisma.TransactionClient,
  userIds: string[],
): Promise<void> {
  if (!userIds.length) return;
  await tx.$executeRaw`UPDATE "users" SET "premium_until" = "welcome_trial_ends_at"
    WHERE "id" = ANY(${userIds}::uuid[]) AND "welcome_trial_ends_at" > now()
      AND ("premium_until" IS NULL OR "premium_until" < "welcome_trial_ends_at")`;
}

/** Xush kelibsiz sinov servisi (API: users, player, billing; worker: billing sweep). */
@Module({ providers: [WelcomeTrialService], exports: [WelcomeTrialService] })
export class WelcomeTrialModule {}
