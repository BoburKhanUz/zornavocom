import { adminReportSchema } from '@zornavo/shared';
import { describe, expect, it, vi } from 'vitest';
import { canAccessSection, sectionForPath } from '../permissions';

const get = vi.fn(async () => []);
const post = vi.fn(async () => ({ id: 'x', status: 'resolved' }));
let mock = true;
vi.mock('../api', () => ({ isMockMode: () => mock, adminHttp: () => ({ get, post }) }));

const { reportsApi, seedReports } = await import('./reports');

describe('admin shikoyatlar', () => {
  it('mock namunalar kontraktga mos', () => {
    for (const r of seedReports()) expect(adminReportSchema.safeParse(r).success).toBe(true);
  });

  it('mock: remove_content shu nishondagi ochiq shikoyatlarni yopadi, dismiss — faqat bittasini', async () => {
    const active = await reportsApi.list({ status: 'active' });
    const first = active[0]!;
    await reportsApi.decide(first.id, 'remove_content');
    const after = await reportsApi.list({ status: 'active' });
    expect(after.find((r) => r.id === first.id)).toBeUndefined();
    const resolved = await reportsApi.list({ status: 'resolved' });
    expect(resolved.find((r) => r.id === first.id)?.target?.visible).toBe(false);
    await reportsApi.decide(after[0]!.id, 'dismiss');
    expect((await reportsApi.list({ status: 'dismissed' })).map((r) => r.id)).toEqual([
      after[0]!.id,
    ]);
  });

  it('real: GET /admin/trust/reports (active → status yuborilmaydi), POST decision', async () => {
    mock = false;
    await reportsApi.list({ status: 'active', targetType: 'playlist' });
    expect(get).toHaveBeenCalledWith('/admin/trust/reports', {
      query: { status: undefined, targetType: 'playlist', limit: 100 },
    });
    await reportsApi.decide('abc', 'resolve', '  trek yashirildi ');
    expect(post).toHaveBeenCalledWith('/admin/trust/reports/abc/decision', {
      decision: 'resolve',
      note: 'trek yashirildi',
    });
    mock = true;
  });

  it("bo'lim: /reports → moderation.review", () => {
    expect(sectionForPath('/reports')).toBe('reports');
    expect(canAccessSection({ permissions: ['moderation.review'] }, 'reports')).toBe(true);
    expect(canAccessSection({ permissions: ['support.manage'] }, 'reports')).toBe(false);
  });
});
