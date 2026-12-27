import { describe, expect, it } from 'vitest';
import { mockPendingCounts } from './api-ext/ops';
import { moderationQueue, approvals } from './mock-data';
import { navBadge } from './pending-counts';

describe('navbat sonlari: menyu belgisi va dashboard kartasi bir manbadan (W21)', () => {
  it('navBadge: faqat moderatsiya/tasdiqlar, faqat > 0, yuklanmagan — belgisiz', () => {
    expect(navBadge('moderation', undefined)).toBeUndefined();
    expect(navBadge('moderation', { moderation: 0, approvals: 3 })).toBeUndefined();
    expect(navBadge('moderation', { moderation: 5, approvals: 3 })).toBe(5);
    expect(navBadge('approvals', { moderation: 5, approvals: 3 })).toBe(3);
    expect(navBadge('users', { moderation: 5, approvals: 3 })).toBeUndefined();
  });

  it('mock dashboard pending = mock navbatlardagi haqiqiy son (avval 0, menyuda qattiq 14)', async () => {
    const data: Record<string, unknown[]> = {
      moderation: moderationQueue,
      approvals,
      tickets: [],
      fraud: [],
    };
    const p = await mockPendingCounts({ list: async (k: never) => data[k as string] ?? [] });
    expect(p.moderation).toBe(moderationQueue.length);
    expect(p.moderation).toBeGreaterThan(0);
    expect(p.approvals).toBe(approvals.filter((a) => a.status === 'pending').length);
    expect(navBadge('moderation', p)).toBe(p.moderation);
  });
});
