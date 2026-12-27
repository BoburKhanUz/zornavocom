import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AudioQuality, PlanCode } from '@zornavo/shared';
import type { Entitlement, PlanFeatures } from '@zornavo/shared';
import Redis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import { addDays } from './core/periods';

const KEY = (userId: string) => `billing:ent:v1:${userId}`;
const MAX_TTL_SEC = 300;
export const LIVE_SUBSCRIPTION_STATUSES = ['trialing', 'active', 'past_due'] as const;

/** Keshlanadigan qism (sozlamalarga bog'liq bo'lmagan). */
interface CachedEntitlement {
  premium: boolean;
  source: 'subscription' | 'family' | 'trial' | 'none';
  planCode: PlanCode | null;
  subscriptionId: string | null;
  status: Entitlement['status'];
  expiresAt: string | null;
  features: PlanFeatures;
}

const NONE: CachedEntitlement = {
  premium: false,
  source: 'none',
  planCode: null,
  subscriptionId: null,
  status: null,
  expiresAt: null,
  features: {},
};

/**
 * **Yagona huquq manbai** — streaming (sifat), skip limiti, reklama va offline shu servisdan foydalanadi:
 *
 * ```ts
 * const ent = await billingEntitlements.getEntitlement(userId);
 * if (!ent.adFree) showAd(); if (requested > ent.maxQuality) deny();
 * ```
 *
 * - Obuna asosidagi qism Redis'da (`billing:ent:v1:<userId>`, ≤ 5 daqiqa, muddati tugashidan oshmaydi) keshlanadi;
 *   obuna/a'zolik o'zgarganda `invalidate(userIds)` chaqiriladi (billing modulining o'zi qiladi).
 * - `all_free_mode` va sifat/skip sozlamalari keshdan keyin qo'llanadi (SettingsService o'z keshiga ega) —
 *   rejim almashganda kesh tozalanishi shart emas.
 * - `past_due` (imtiyoz davri) ham Premium hisoblanadi (`graceUntil` gacha).
 */
@Injectable()
export class BillingEntitlementService {
  private readonly logger = new Logger(BillingEntitlementService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async getEntitlement(userId: string): Promise<Entitlement> {
    const base = await this.cachedBase(userId);
    const [allFree, freeQ, premiumQ, skipLimit, shuffleOnly] = await Promise.all([
      this.settings.get('all_free_mode'),
      this.settings.get('free_max_quality'),
      this.settings.get('premium_max_quality'),
      this.settings.get('free_skip_limit_per_hour'),
      this.settings.get('free_shuffle_only'),
    ]);
    if (base.premium) {
      const f = base.features;
      return {
        premium: true,
        source: base.source,
        planCode: base.planCode,
        subscriptionId: base.subscriptionId,
        status: base.status,
        expiresAt: base.expiresAt,
        maxQuality: (f.maxQuality as AudioQuality | undefined) ?? premiumQ,
        adFree: f.adFree ?? true,
        offline: f.offline ?? true,
        unlimitedSkips: f.unlimitedSkips ?? true,
        skipLimitPerHour: (f.unlimitedSkips ?? true) ? 0 : skipLimit,
        earlyAccess: f.earlyAccess ?? true,
        shuffleOnly: false,
      };
    }
    if (allFree) {
      return {
        premium: true,
        source: 'all_free',
        planCode: null,
        subscriptionId: null,
        status: null,
        expiresAt: null,
        maxQuality: premiumQ,
        adFree: true,
        offline: true,
        unlimitedSkips: true,
        skipLimitPerHour: 0,
        earlyAccess: true,
        shuffleOnly: false,
      };
    }
    const offlineRequiresPremium = await this.settings.get('offline_requires_premium');
    return {
      premium: false,
      source: 'none',
      planCode: null,
      subscriptionId: null,
      status: base.status,
      expiresAt: null,
      maxQuality: freeQ,
      adFree: false,
      offline: !offlineRequiresPremium,
      unlimitedSkips: skipLimit === 0,
      skipLimitPerHour: skipLimit,
      earlyAccess: false,
      shuffleOnly,
    };
  }

  /** Obuna/a'zolik o'zgarganda (tranzaksiya commit bo'lgandan keyin) chaqiriladi. */
  async invalidate(userIds: Iterable<string | null | undefined>): Promise<void> {
    const keys = [...new Set([...userIds].filter((x): x is string => Boolean(x)))].map(KEY);
    if (!keys.length) return;
    await this.redis
      .del(...keys)
      .catch((err) => this.logger.warn({ err }, 'Entitlement keshi tozalanmadi'));
  }

  private async cachedBase(userId: string): Promise<CachedEntitlement> {
    try {
      const raw = await this.redis.get(KEY(userId));
      if (raw) return JSON.parse(raw) as CachedEntitlement;
    } catch {
      /* Redis ishlamasa DB'dan */
    }
    const base = await this.compute(userId);
    let ttl = MAX_TTL_SEC;
    if (base.expiresAt)
      ttl = Math.max(
        1,
        Math.min(ttl, Math.floor((Date.parse(base.expiresAt) - Date.now()) / 1000)),
      );
    await this.redis.set(KEY(userId), JSON.stringify(base), 'EX', ttl).catch(() => undefined);
    return base;
  }

  /** DB'dan hisoblash: faol a'zolik (egasi ham a'zo) + jonli obuna. */
  async compute(userId: string, now = new Date()): Promise<CachedEntitlement> {
    const m = await this.prisma.subscriptionMember.findFirst({
      where: {
        userId,
        status: 'active',
        subscription: { status: { in: [...LIVE_SUBSCRIPTION_STATUSES] } },
      },
      include: { subscription: { include: { plan: true } } },
    });
    if (!m) return this.welcomeTrial(userId, now);
    const s = m.subscription;
    const graceDays = await this.settings.get('subscription_grace_days');
    const expires = effectiveExpiry(s, graceDays);
    if (!expires || expires <= now)
      return { ...(await this.welcomeTrial(userId, now)), status: s.status };
    return {
      premium: true,
      source: m.role === 'owner' ? 'subscription' : 'family',
      planCode: s.plan.code as PlanCode,
      subscriptionId: s.id,
      status: s.status,
      expiresAt: expires.toISOString(),
      features: (s.plan.features ?? {}) as PlanFeatures,
    };
  }

  /** Obunasiz: faol xush kelibsiz sinov (`users.welcome_trial_ends_at`) — Premium, aks holda bepul. */
  private async welcomeTrial(userId: string, now: Date): Promise<CachedEntitlement> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { welcomeTrialEndsAt: true },
    });
    const end = u?.welcomeTrialEndsAt;
    if (!end || end <= now) return NONE;
    return {
      premium: true,
      source: 'trial',
      planCode: null,
      subscriptionId: null,
      status: null,
      expiresAt: end.toISOString(),
      features: {},
    };
  }
}

/**
 * Premium qachongacha: past_due — graceUntil; trialing — trialEndsAt (+grace, agar davr oxiri yo'q bo'lsa);
 * active — currentPeriodEnd + grace (sweep kechiksa ham foydalanuvchi uzilib qolmaydi; sweep past_due qo'yadi).
 */
export function effectiveExpiry(
  s: {
    status: string;
    currentPeriodEnd: Date | null;
    trialEndsAt: Date | null;
    graceUntil: Date | null;
  },
  graceDays: number,
): Date | null {
  if (s.status === 'past_due')
    return s.graceUntil ?? (s.currentPeriodEnd ? addDays(s.currentPeriodEnd, graceDays) : null);
  const end = s.status === 'trialing' ? (s.trialEndsAt ?? s.currentPeriodEnd) : s.currentPeriodEnd;
  return end ? addDays(end, graceDays) : null;
}
