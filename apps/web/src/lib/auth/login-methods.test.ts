import type { IdentityInfo, UserMe } from '@zornavo/shared';
import { describe, expect, it, vi } from 'vitest';

// Mock kodi (demo OTP) faqat mock build'da faol — testda shu rejimni yoqamiz (importlardan oldin).
vi.hoisted(() => {
  process.env.ZORNAVO_MOCKS_COMPILED = 'true';
});
import {
  createMockIdentityApi,
  makeIdentity,
  MOCK_TAKEN_EMAIL,
  MOCK_TAKEN_PHONE,
  type MockIdentityState,
} from '../api/mock/identities';
import { MOCK_OTP_CODE } from '../api/mock/seed';
import { canUnlink, missingProviders, stepUpMethods } from './login-methods';

const all = { google: true, apple: true, telegram: true };
const none = { google: false, apple: false, telegram: false };

describe('kirish usullari — UI qoidalari', () => {
  const phone = makeIdentity('phone', { detail: '+99890***4567' });
  const email = makeIdentity('email', { verified: false });
  const google = makeIdentity('google');

  it("oxirgi tasdiqlangan usulni uzib bo'lmaydi (tasdiqlanmagan email hisobga olinmaydi)", () => {
    expect(canUnlink([phone], phone.id)).toBe(false);
    expect(canUnlink([phone, email], phone.id)).toBe(false);
    expect(canUnlink([phone, email], email.id)).toBe(true);
    expect(canUnlink([phone, google], phone.id)).toBe(true);
  });

  it("bog'lanmagan usullar: telefon/email doim, ijtimoiylar faqat sozlangan bo'lsa", () => {
    expect(missingProviders([phone], all)).toEqual(['email', 'google', 'apple', 'telegram']);
    expect(missingProviders([phone], none)).toEqual(['email']);
    expect(missingProviders([phone, email, google], all)).toEqual(['apple', 'telegram']);
  });

  it('step-up usullari tasdiqlangan identifikatorlardan; 2FA talab qilinsa — faqat TOTP', () => {
    expect(stepUpMethods([phone, email, google], all, false)).toEqual(['sms', 'google']);
    expect(stepUpMethods([google], none, false)).toEqual([]);
    expect(stepUpMethods([makeIdentity('email'), makeIdentity('telegram')], all, false)).toEqual([
      'password',
      'telegram',
    ]);
    expect(stepUpMethods([phone], all, true)).toEqual(['totp']);
  });
});

describe('mock kirish usullari API (skrinshot/demo rejim)', () => {
  const user: UserMe = {
    id: '00000000-0000-4000-8000-000000000010',
    displayName: 'Demo',
    avatarUrl: null,
    phone: '+998901234567',
    email: null,
    locale: 'uz-Latn',
    roles: ['listener'],
    hideExplicit: false,
    createdAt: '2026-01-01T00:00:00Z',
  } as UserMe;
  const setup = () => {
    const state: MockIdentityState = {};
    return {
      state,
      api: createMockIdentityApi({ state, save: () => {}, requireUser: () => user }),
    };
  };
  const code = (e: () => unknown) => {
    try {
      e();
    } catch (err) {
      return (err as { code: string }).code;
    }
    return null;
  };

  it("foydalanuvchidan boshlang'ich ro'yxat; step-up'siz bog'lash rad", () => {
    const { api } = setup();
    expect(api.identities().map((i: IdentityInfo) => i.provider)).toEqual(['phone']);
    expect(code(() => api.linkGoogle())).toBe('STEP_UP_REQUIRED');
    expect(code(() => api.stepUp({ method: 'sms', code: '000000' }))).toBe('OTP_INVALID');
  });

  it("bog'lash, takroriy provayder, band qiymat, tasdiqlanmagan email va uzish qoidalari", () => {
    const { api } = setup();
    api.stepUp({ method: 'sms', code: MOCK_OTP_CODE });
    expect(api.linkGoogle().map((i) => i.provider)).toEqual(['phone', 'google']);
    expect(code(() => api.linkGoogle())).toBe('PROVIDER_ALREADY_LINKED');
    expect(code(() => api.linkEmail({ email: MOCK_TAKEN_EMAIL, password: 'Passw0rd!' }))).toBe(
      'IDENTITY_IN_USE',
    );
    const list = api.linkEmail({ email: 'new@zornavo.uz', password: 'Passw0rd!' });
    expect(list.find((i) => i.provider === 'email')?.verified).toBe(false);
    expect(api.linkApple().find((i) => i.provider === 'apple')?.privateRelay).toBe(true);
    const phoneId = list.find((i) => i.provider === 'phone')!.id;
    const googleId = list.find((i) => i.provider === 'google')!.id;
    api.unlinkIdentity(googleId);
    const appleId = api.identities().find((i) => i.provider === 'apple')!.id;
    api.unlinkIdentity(appleId);
    expect(code(() => api.unlinkIdentity(phoneId))).toBe('LAST_IDENTITY');
    expect(code(() => api.unlinkIdentity('nope'))).toBe('NOT_FOUND');
  });

  it("telefon bog'lash: noto'g'ri kod va band raqam", () => {
    const state: MockIdentityState = {};
    const api = createMockIdentityApi({
      state,
      save: () => {},
      requireUser: () => ({ ...user, phone: null, email: 'a@b.uz' }),
    });
    api.stepUp({ method: 'password', password: 'Passw0rd!' });
    expect(code(() => api.linkPhoneVerify({ phone: '+998901112233', code: '111111' }))).toBe(
      'OTP_INVALID',
    );
    expect(code(() => api.linkPhoneVerify({ phone: MOCK_TAKEN_PHONE, code: MOCK_OTP_CODE }))).toBe(
      'IDENTITY_IN_USE',
    );
    expect(
      api.linkPhoneVerify({ phone: '+998901112233', code: MOCK_OTP_CODE }).map((i) => i.provider),
    ).toEqual(['email', 'phone']);
  });
});
