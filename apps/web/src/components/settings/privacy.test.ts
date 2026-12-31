import { updateMeSchema, userMeSchema } from '@zornavo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import ru from '@/messages/ru.json';
import uzCyrl from '@/messages/uz-Cyrl.json';
import uzLatn from '@/messages/uz-Latn.json';
import { personalRecsOn, supporterBadgesShown } from './privacy-section';

const UUID = '11111111-1111-4111-8111-111111111111';
const me = (prefs?: Record<string, unknown>) => ({
  id: UUID,
  displayName: 'Demo',
  avatarUrl: null,
  phone: null,
  email: null,
  locale: 'uz-Latn',
  roles: ['listener'],
  hideExplicit: false,
  createdAt: new Date().toISOString(),
  ...(prefs
    ? {
        preferences: {
          audioQuality: 'auto',
          privateSession: false,
          privateSessionExpiresAt: null,
          ...prefs,
        },
      }
    : {}),
});

describe("maxfiylik: qo'llab-quvvatlovchi nishonlari", () => {
  it("standart — ko'rinadi; faqat showSupporterBadges=false yashiradi", () => {
    expect(supporterBadgesShown(null)).toBe(true);
    expect(supporterBadgesShown({})).toBe(true);
    expect(supporterBadgesShown(userMeSchema.parse(me({ showSupporterBadges: true })))).toBe(true);
    expect(supporterBadgesShown(userMeSchema.parse(me({ showSupporterBadges: false })))).toBe(
      false,
    );
  });

  it('kontrakt: PATCH /me showSupporterBadges qabul qiladi (boolean)', () => {
    expect(updateMeSchema.safeParse({ showSupporterBadges: false }).success).toBe(true);
    expect(updateMeSchema.safeParse({ showSupporterBadges: 'no' }).success).toBe(false);
  });

  it('matnlar 4 tilda', () => {
    for (const m of [uzLatn, uzCyrl, ru, en]) {
      expect(m.settings.publicProfile).toBeTruthy();
      expect(m.settings.supporterBadges).toBeTruthy();
      expect(m.settings.supporterBadgesHint).toContain('#');
    }
  });
});

describe('PATCH /me showSupporterBadges — HTTP klient', () => {
  const calls: { url: string; init: RequestInit }[] = [];
  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify(me({ showSupporterBadges: false })), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('body va javob sxemasi', async () => {
    const { createHttpApi } = await import('@/lib/api/http');
    const u = await createHttpApi('https://api.test').updateMe({ showSupporterBadges: false });
    expect(calls[0]!.url).toBe('https://api.test/me');
    expect(calls[0]!.init.method).toBe('PATCH');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ showSupporterBadges: false });
    expect(u.preferences?.showSupporterBadges).toBe(false);
  });
});

describe('mock API', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('ZORNAVO_MOCKS_COMPILED', 'true');
    localStorage.clear();
  });

  it("updateMe showSupporterBadges ni preferences'ga yozadi va saqlaydi", async () => {
    const { createMockApi } = await import('@/lib/api/mock');
    const { MOCK_OTP_CODE } = await import('@/lib/api/mock/constants');
    const api = createMockApi({ latencyMs: 0 });
    await api.auth.requestPhoneOtp({ phone: '+998901234567' });
    await api.auth.verifyPhoneOtp({
      phone: '+998901234567',
      code: MOCK_OTP_CODE,
      displayName: 'Demo',
    });
    expect(supporterBadgesShown(await api.me())).toBe(true);
    const u = await api.updateMe({ showSupporterBadges: false });
    expect(u.preferences).toMatchObject({ showSupporterBadges: false });
    expect(userMeSchema.safeParse(u).success).toBe(true);
    expect(supporterBadgesShown(await api.me())).toBe(false);
    await api.updateMe({ hideExplicit: true });
    expect(supporterBadgesShown(await api.me())).toBe(false);
  });
});

describe('shaxsiy tavsiyalar', () => {
  it('standart — yoqiq; PATCH /me kontrakti', () => {
    expect(personalRecsOn(null)).toBe(true);
    // Eski API javobida maydon yo'q — yoqiq deb o'qiladi
    expect(personalRecsOn(userMeSchema.parse(me({ showSupporterBadges: true })))).toBe(true);
    const off = me({ showSupporterBadges: true, personalizedRecommendations: false });
    expect(personalRecsOn(userMeSchema.parse(off))).toBe(false);
    expect(updateMeSchema.safeParse({ personalizedRecommendations: false }).success).toBe(true);
    expect(updateMeSchema.safeParse({ personalizedRecommendations: 0 }).success).toBe(false);
  });

  it('algoritm sahifasi: 4 tilda bir xil bandlar', () => {
    const shape = (m: { recsInfo: { sections: Record<string, { items: object }> } }) =>
      Object.entries(m.recsInfo.sections).map(([k, s]) => [k, Object.keys(s.items).length]);
    for (const m of [uzLatn, uzCyrl, ru, en])
      expect(shape(m)).toEqual([
        ['signals', 5],
        ['where', 4],
        ['common', 2],
        ['ads', 3],
        ['off', 5],
        ['more', 2],
      ]);
  });
});
