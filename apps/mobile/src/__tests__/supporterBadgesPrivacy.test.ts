import { updateMeSchema, userMeSchema, type UserMe } from '@zornavo/shared';
import { loginResponseSchema } from '@/api';
import { createApiClient } from '@/api/client';
import { MOCK_OTP_CODE } from '@/api/mock/data';
import { createMockServer } from '@/api/mock/server';
import en from '@/i18n/locales/account/en';
import ru from '@/i18n/locales/account/ru';
import uzCyrl from '@/i18n/locales/account/uz-Cyrl';
import uzLatn from '@/i18n/locales/account/uz-Latn';

const mockUpdate = jest.fn();
jest.mock('@/api', () => ({
  loginResponseSchema: jest.requireActual('@/api').loginResponseSchema,
  api: { me: { update: (...a: unknown[]) => mockUpdate(...a) }, auth: {} },
  client: { setTokens: jest.fn(), logout: jest.fn() },
  onSessionEnd: jest.fn(),
}));
jest.mock('@/lib/push', () => ({ push: { unregister: jest.fn() } }));

// eslint-disable-next-line import/first
import { personalRecsOn, supporterBadgesShown, useAuth } from '@/stores/auth';

const user = (prefs?: Partial<NonNullable<UserMe['preferences']>>): UserMe => ({
  id: '11111111-1111-4111-8111-111111111111',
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
          showSupporterBadges: true,
          personalizedRecommendations: true,
          ...prefs,
        },
      }
    : {}),
});

describe("maxfiylik: qo'llab-quvvatlovchi nishonlari (mobil)", () => {
  beforeEach(() => mockUpdate.mockReset());

  it("standart — ko'rinadi; faqat showSupporterBadges=false yashiradi", () => {
    expect(supporterBadgesShown(null)).toBe(true);
    expect(supporterBadgesShown(user())).toBe(true);
    expect(supporterBadgesShown(user({ showSupporterBadges: false }))).toBe(false);
    expect(updateMeSchema.safeParse({ showSupporterBadges: false }).success).toBe(true);
  });

  it("store: optimistik o'zgartirish va PATCH /me; server javobi saqlanadi", async () => {
    useAuth.setState({ status: 'authed', user: user() });
    let resolve!: (u: UserMe) => void;
    mockUpdate.mockReturnValueOnce(new Promise<UserMe>((r) => (resolve = r)));
    const p = useAuth.getState().setShowSupporterBadges(false);
    expect(supporterBadgesShown(useAuth.getState().user)).toBe(false); // darhol
    expect(mockUpdate).toHaveBeenCalledWith({ showSupporterBadges: false });
    resolve(user({ showSupporterBadges: false, audioQuality: 'high' }));
    await p;
    expect(useAuth.getState().user?.preferences).toMatchObject({
      showSupporterBadges: false,
      audioQuality: 'high',
    });
  });

  it("store: xato bo'lsa eski holat qaytadi va xato otiladi", async () => {
    useAuth.setState({ status: 'authed', user: user({ showSupporterBadges: true }) });
    mockUpdate.mockRejectedValueOnce(new Error('offline'));
    await expect(useAuth.getState().setShowSupporterBadges(false)).rejects.toThrow('offline');
    expect(supporterBadgesShown(useAuth.getState().user)).toBe(true);
  });

  it("tez bosishlar: bitta so'rov parvozda, oraliq tanlovlar tashlanadi, oxirgisi yuboriladi (latest-wins)", async () => {
    useAuth.setState({ status: 'authed', user: user({ showSupporterBadges: true }) });
    const pending: ((u: UserMe) => void)[] = [];
    mockUpdate.mockImplementation(
      (patch: { showSupporterBadges: boolean }) =>
        new Promise<UserMe>((r) =>
          pending.push(() => r(user({ showSupporterBadges: patch.showSupporterBadges }))),
        ),
    );
    const s = useAuth.getState();
    const p1 = s.setShowSupporterBadges(false);
    expect(mockUpdate).toHaveBeenCalledTimes(1); // birinchisi darhol yuborildi
    const p2 = s.setShowSupporterBadges(true);
    const p3 = s.setShowSupporterBadges(false);
    const p4 = s.setShowSupporterBadges(true);
    expect(supporterBadgesShown(useAuth.getState().user)).toBe(true); // UI — oxirgi bosish
    expect(mockUpdate).toHaveBeenCalledTimes(1); // parvozdagi so'rov tugaguncha yangi so'rov yo'q
    pending.shift()!(user({ showSupporterBadges: false }));
    await expect(p1).resolves.toBe('superseded');
    // Server javobi (false) optimistik tanlovni (true) bosib ketmaydi.
    expect(supporterBadgesShown(useAuth.getState().user)).toBe(true);
    await expect(p2).resolves.toBe('superseded');
    await expect(p3).resolves.toBe('superseded');
    await new Promise((r) => setTimeout(r, 0));
    expect(mockUpdate).toHaveBeenCalledTimes(2);
    expect(mockUpdate).toHaveBeenLastCalledWith({ showSupporterBadges: true });
    pending.shift()!(user({ showSupporterBadges: true }));
    await expect(p4).resolves.toBe('saved');
    expect(supporterBadgesShown(useAuth.getState().user)).toBe(true);
  });

  it("tez bosishlar: oxirgi tanlov server tasdiqlagan qiymatga teng bo'lsa — ikkinchi so'rov yuborilmaydi", async () => {
    useAuth.setState({ status: 'authed', user: user({ showSupporterBadges: true }) });
    let release!: () => void;
    mockUpdate.mockImplementationOnce(
      () => new Promise<UserMe>((r) => (release = () => r(user({ showSupporterBadges: false })))),
    );
    const s = useAuth.getState();
    const a = s.setShowSupporterBadges(false);
    const b = s.setShowSupporterBadges(true);
    const c = s.setShowSupporterBadges(false);
    release();
    await expect(a).resolves.toBe('superseded');
    await expect(b).resolves.toBe('superseded');
    await expect(c).resolves.toBe('unchanged');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(supporterBadgesShown(useAuth.getState().user)).toBe(false);
  });

  it("oxirgi so'rov xato bo'lsa — oxirgi server tasdiqlagan qiymatga qaytadi (oraliq optimistik qiymatga emas)", async () => {
    useAuth.setState({ status: 'authed', user: user({ showSupporterBadges: true }) });
    let release!: () => void;
    mockUpdate
      .mockImplementationOnce(
        () => new Promise<UserMe>((r) => (release = () => r(user({ showSupporterBadges: false })))),
      )
      .mockImplementationOnce(() => Promise.reject(new Error('offline')));
    const s = useAuth.getState();
    const p1 = s.setShowSupporterBadges(false);
    const p2 = s.setShowSupporterBadges(true);
    release();
    await expect(p1).resolves.toBe('superseded');
    await expect(p2).rejects.toThrow('offline');
    // Server oxirgi marta `false` ni tasdiqlagan — UI ham shunda (server bilan bir xil).
    expect(supporterBadgesShown(useAuth.getState().user)).toBe(false);
  });

  it('mehmon: hech narsa yuborilmaydi', async () => {
    useAuth.setState({ status: 'guest', user: null });
    await useAuth.getState().setShowSupporterBadges(false);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("mock server PATCH /me showSupporterBadges ni preferences'ga yozadi", async () => {
    const server = createMockServer();
    let tokens: unknown = null;
    const tokenStore = { get: async () => tokens, set: async (t: unknown) => void (tokens = t) };
    const c = createApiClient({ transport: server.transport, tokenStore: tokenStore as never });
    await c.post('/auth/phone/request', { phone: '+998901234567' }, { auth: 'none' });
    const res = await c.post(
      '/auth/phone/verify',
      { phone: '+998901234567', code: MOCK_OTP_CODE },
      { auth: 'none', schema: loginResponseSchema },
    );
    await c.setTokens(res as never);
    expect(
      supporterBadgesShown(await c.get('/me', { auth: 'required', schema: userMeSchema })),
    ).toBe(true);
    const u = await c.patch(
      '/me',
      { showSupporterBadges: false },
      { auth: 'required', schema: userMeSchema },
    );
    expect(u.preferences?.showSupporterBadges).toBe(false);
    expect(
      supporterBadgesShown(await c.get('/me', { auth: 'required', schema: userMeSchema })),
    ).toBe(false);
  });

  it("shaxsiy tavsiyalar: server tasdig'idan keyin o'zgaradi, boshqa sozlamani bosib ketmaydi; xatoda eski holat", async () => {
    useAuth.setState({ status: 'authed', user: user({ showSupporterBadges: false }) });
    mockUpdate.mockResolvedValueOnce(
      user({ showSupporterBadges: true, personalizedRecommendations: false }),
    );
    await useAuth.getState().setPersonalizedRecommendations(false);
    expect(mockUpdate).toHaveBeenCalledWith({ personalizedRecommendations: false });
    expect(personalRecsOn(useAuth.getState().user)).toBe(false);
    expect(supporterBadgesShown(useAuth.getState().user)).toBe(false);
    mockUpdate.mockRejectedValueOnce(new Error('offline'));
    await expect(useAuth.getState().setPersonalizedRecommendations(true)).rejects.toThrow(
      'offline',
    );
    expect(personalRecsOn(useAuth.getState().user)).toBe(false);
  });

  it('matnlar 4 tilda', () => {
    for (const b of [uzLatn, uzCyrl, ru, en] as unknown as { privacy: Record<string, string> }[]) {
      for (const k of [
        'profileTitle',
        'supporterBadges',
        'supporterBadgesHint',
        'saved',
        'saveFailed',
        'recsTitle',
        'personalRecs',
        'personalRecsHint',
        'howRecsWork',
      ])
        expect(b.privacy[k]).toBeTruthy();
    }
  });
});
