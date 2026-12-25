import { beforeEach, describe, expect, it, vi } from 'vitest';

/** W21: mock rejimda 2FA oqimi (SEC2-N01) sinab ko'rilishi mumkin — mfa@zornavo.com akkaunti. */
describe('mock API: 2FA talab qiladigan akkaunt', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('ZORNAVO_MOCKS_COMPILED', 'true');
    localStorage.clear();
  });

  it("mfa@zornavo.com — mfaRequired, so'rovlar 403 MFA_REQUIRED, kod bilan tasdiqlangach ochiladi (yangilanishdan keyin ham)", async () => {
    const { createMockApi } = await import('./mock');
    const { MOCK_MFA_EMAIL, MOCK_OTP_CODE } = await import('./mock/constants');
    expect(MOCK_MFA_EMAIL).toBe('mfa@zornavo.com');
    const api = createMockApi({ latencyMs: 0 });
    const s = await api.auth.emailLogin({ email: MOCK_MFA_EMAIL, password: 'password123' });
    expect(s.mfaRequired).toBe(true);
    await expect(api.me()).rejects.toMatchObject({ statusCode: 403, code: 'MFA_REQUIRED' });

    // Sahifa yangilandi (yangi mock instansiyasi, localStorage saqlangan) — hali ham 2FA kerak: global oyna ochiladi.
    const reloaded = createMockApi({ latencyMs: 0 });
    await expect(reloaded.me()).rejects.toMatchObject({ code: 'MFA_REQUIRED' });
    await expect(reloaded.auth.verifyMfa('000000')).rejects.toMatchObject({
      code: 'MFA_INVALID_CODE',
    });
    const ok = await reloaded.auth.verifyMfa(MOCK_OTP_CODE);
    expect(ok.mfaRequired).toBe(false);
    await expect(reloaded.me()).resolves.toMatchObject({ email: MOCK_MFA_EMAIL });
  });

  it("oddiy email — 2FA so'ralmaydi", async () => {
    const { createMockApi } = await import('./mock');
    const api = createMockApi({ latencyMs: 0 });
    const s = await api.auth.emailLogin({ email: 'demo@zornavo.uz', password: 'password123' });
    expect(s.mfaRequired ?? false).toBe(false);
    await expect(api.me()).resolves.toMatchObject({ email: 'demo@zornavo.uz' });
  });
});
