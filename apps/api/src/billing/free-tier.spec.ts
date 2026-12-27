import {
  buildPlanComparison,
  collectionPlayIntent,
  DEFAULT_PUBLIC_SETTINGS,
  formatCountdown,
  nextRepeatMode,
  trialDaysLeft,
} from '@zornavo/shared';
import { SETTINGS } from '../settings/settings.registry';
import { WelcomeTrialService } from './welcome-trial.service';

const DAY = 86_400_000;

describe('bepul tarif (shared helperlar)', () => {
  it('taqqoslash jadvali sozlamalardan quriladi (skip limiti raqami, shuffle, sifat)', () => {
    const rows = buildPlanComparison({
      ...DEFAULT_PUBLIC_SETTINGS,
      ads_enabled: true,
      free_skip_limit_per_hour: 6,
      free_shuffle_only: true,
      free_max_quality: 'normal',
      premium_max_quality: 'high',
    });
    const by = Object.fromEntries(rows.map((r) => [r.row, r]));
    expect(by.skips!.free).toEqual({ kind: 'perHour', count: 6 });
    expect(by.skips!.premium).toEqual({ kind: 'unlimited' });
    expect(by.pickTrack!.free).toEqual({ kind: 'shuffleOnly' });
    expect(by.repeatOne!.free).toEqual({ kind: 'no' });
    expect(by.ads!.free).toEqual({ kind: 'withAds' });
    expect(by.quality!.free).toEqual({ kind: 'kbps', kbps: 128 });
    expect(by.quality!.premium).toEqual({ kind: 'kbps', kbps: 256 });
    const off = Object.fromEntries(
      buildPlanComparison({
        ...DEFAULT_PUBLIC_SETTINGS,
        free_skip_limit_per_hour: 0,
        free_shuffle_only: false,
        oqim_access: 'tuning_premium',
      }).map((r) => [r.row, r]),
    );
    expect(off.skips!.free).toEqual({ kind: 'unlimited' });
    expect(off.pickTrack!.free).toEqual({ kind: 'yes' });
    expect(off.oqimTuning!.free).toEqual({ kind: 'basic' });
  });

  it('shuffle-only: albom/pleylist/yoqqanlar — aralash, qidiruv — tanlangan trek', () => {
    expect(
      collectionPlayIntent(
        { shuffleOnly: true, context: 'album', index: 3, total: 10 },
        () => 0.55,
      ),
    ).toEqual({ startIndex: 5, shuffle: true, restricted: true });
    expect(
      collectionPlayIntent({ shuffleOnly: true, context: 'liked', index: 0, total: 1 }, () => 0.99),
    ).toEqual({ startIndex: 0, shuffle: true, restricted: true });
    expect(
      collectionPlayIntent({ shuffleOnly: true, context: 'search', index: 3, total: 10 }),
    ).toEqual({ startIndex: 3, shuffle: false, restricted: false });
    expect(
      collectionPlayIntent({ shuffleOnly: false, context: 'playlist', index: 2, total: 10 }),
    ).toEqual({ startIndex: 2, shuffle: false, restricted: false });
  });

  it('takrorlash aylanmasi: bepul tarifda "bittasini takrorlash" yo\'q', () => {
    expect(nextRepeatMode('off', true)).toBe('all');
    expect(nextRepeatMode('all', true)).toBe('off');
    expect(nextRepeatMode('all', false)).toBe('one');
    expect(nextRepeatMode('one', false)).toBe('off');
  });

  it('sinov kunlari va teskari sanoq', () => {
    const now = Date.parse('2027-01-01T00:00:00Z');
    expect(trialDaysLeft(new Date(now + 2.5 * DAY).toISOString(), now)).toBe(3);
    expect(trialDaysLeft(new Date(now - 1).toISOString(), now)).toBe(0);
    expect(trialDaysLeft(null, now)).toBe(0);
    expect(formatCountdown(65)).toBe('1:05');
    expect(formatCountdown(3725)).toBe('1:02:05');
  });

  it("sozlamalar: standart qiymatlar va to'rt ko'z", () => {
    expect(SETTINGS.free_skip_limit_per_hour.default).toBe(6);
    expect(SETTINGS.free_shuffle_only.default).toBe(true);
    expect(SETTINGS.welcome_trial_days.default).toBe(30);
    expect(SETTINGS.welcome_trial_days.schema.safeParse(0).success).toBe(true);
    expect(SETTINGS.welcome_trial_days.schema.safeParse(-1).success).toBe(false);
    expect(SETTINGS.all_free_mode.default).toBe(true);
  });
});

describe('WelcomeTrialService', () => {
  function make(opts: {
    settings?: Record<string, unknown>;
    user?: Record<string, unknown> | null;
    subs?: number;
    members?: number;
    updated?: number;
  }) {
    const settings: Record<string, unknown> = {
      welcome_trial_days: 30,
      all_free_mode: false,
      welcome_trial_reminder_days: [3, 1],
      ...opts.settings,
    };
    const prisma = {
      user: {
        findUnique: jest
          .fn()
          .mockResolvedValue(
            opts.user === undefined
              ? { welcomeTrialStartedAt: null, welcomeTrialEndsAt: null, deletedAt: null }
              : opts.user,
          ),
        updateMany: jest.fn().mockResolvedValue({ count: opts.updated ?? 1 }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      subscription: { count: jest.fn().mockResolvedValue(opts.subs ?? 0) },
      subscriptionMember: { count: jest.fn().mockResolvedValue(opts.members ?? 0) },
    };
    const notifications = { notify: jest.fn().mockResolvedValue({ id: 'n' }) };
    const redis = { del: jest.fn().mockResolvedValue(1) };
    const svc = new WelcomeTrialService(
      prisma as never,
      { get: jest.fn(async (k: string) => settings[k]) } as never,
      notifications as never,
      redis as never,
    );
    return { svc, prisma, notifications, redis };
  }
  const now = new Date('2027-01-01T00:00:00Z');

  it('yangi foydalanuvchiga N kun beriladi (premium_until ham), bildirishnoma va kesh tozalash', async () => {
    const { svc, prisma, notifications, redis } = make({});
    const end = await svc.ensure('u1', now);
    expect(end?.toISOString()).toBe('2027-01-31T00:00:00.000Z');
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'u1', welcomeTrialStartedAt: null },
      data: { welcomeTrialStartedAt: now, welcomeTrialEndsAt: end, premiumUntil: end },
    });
    expect(redis.del).toHaveBeenCalledWith('billing:ent:v1:u1');
    expect(notifications.notify).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        titleKey: 'notifications.billing.welcome_trial_started',
        dedupeKey: 'welcome-trial:u1:started',
      }),
    );
  });

  it("berilmaydi: 0 kun, hamma bepul rejimi, avval obunasi bo'lgan, allaqachon olgan", async () => {
    for (const o of [
      { settings: { welcome_trial_days: 0 } },
      { settings: { all_free_mode: true } },
      { subs: 1 },
      { members: 1 },
    ]) {
      const { svc, prisma } = make(o);
      expect(await svc.ensure('u1', now)).toBeNull();
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
    }
    const started = make({
      user: {
        welcomeTrialStartedAt: new Date(now.getTime() - DAY),
        welcomeTrialEndsAt: new Date(now.getTime() + DAY),
        deletedAt: null,
      },
    });
    expect((await started.svc.ensure('u1', now))?.toISOString()).toBe('2027-01-02T00:00:00.000Z');
    expect(started.prisma.user.updateMany).not.toHaveBeenCalled();
    const expired = make({
      user: {
        welcomeTrialStartedAt: new Date(now.getTime() - 40 * DAY),
        welcomeTrialEndsAt: new Date(now.getTime() - 10 * DAY),
        deletedAt: null,
      },
    });
    expect(await expired.svc.ensure('u1', now)).toBeNull();
  });

  it("parallel so'rov: faqat bittasi bildirishnoma yuboradi", async () => {
    const { svc, notifications } = make({ updated: 0 });
    expect(await svc.ensure('u1', now)).toBeNull();
    expect(notifications.notify).not.toHaveBeenCalled();
  });

  it("eslatmalar: eng kichik mos oraliq (3 kun → 1 kun), obuna olganlarga yo'q; tugaganda bir marta", async () => {
    const { svc, prisma, notifications } = make({});
    const in2d = new Date(now.getTime() + 2 * DAY);
    const in12h = new Date(now.getTime() + DAY / 2);
    prisma.user.findMany
      .mockResolvedValueOnce([
        { id: 'a', welcomeTrialEndsAt: in2d, premiumUntil: in2d },
        { id: 'b', welcomeTrialEndsAt: in12h, premiumUntil: in12h },
        { id: 'c', welcomeTrialEndsAt: in2d, premiumUntil: new Date(now.getTime() + 40 * DAY) },
      ])
      .mockResolvedValueOnce([
        {
          id: 'd',
          welcomeTrialEndsAt: new Date(now.getTime() - 60_000),
          premiumUntil: new Date(now.getTime() - 60_000),
        },
      ]);
    const r = await svc.sweep(now);
    expect(r).toEqual({ reminders: 2, ended: 1 });
    const calls = notifications.notify.mock.calls.map(([u, i]) => [
      u,
      i.titleKey,
      i.dedupeKey,
      i.params?.days,
    ]);
    expect(calls).toEqual([
      [
        'a',
        'notifications.billing.welcome_trial_ending',
        `welcome-trial:a:ending:${in2d.toISOString()}:3`,
        2,
      ],
      [
        'b',
        'notifications.billing.welcome_trial_ending',
        `welcome-trial:b:ending:${in12h.toISOString()}:1`,
        1,
      ],
      [
        'd',
        'notifications.billing.welcome_trial_ended',
        expect.stringContaining('welcome-trial:d:ended:'),
        undefined,
      ],
    ]);
  });
});
