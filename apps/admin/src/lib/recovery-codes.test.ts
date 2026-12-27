import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminUserMfaSchema, mfaRecoveryStatusSchema } from '@zornavo/shared';

/** W35: admin mock rejimida 2FA zaxira kodlari (API bilan bir xil kontrakt va kodlar). */
describe('admin mock: zaxira kodlar', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('holat, qayta yaratish (10 ta, abcd-efgh), kirishda zaxira kod bilan — soni kamayadi', async () => {
    const { mockApi } = await import('./mock-api');
    const api = mockApi();
    const before = mfaRecoveryStatusSchema.parse(await api.recoveryStatus());
    expect(before).toMatchObject({ mfaEnabled: true, remaining: 2, total: 10 });
    const codes = await api.regenerateRecoveryCodes();
    expect(codes).toHaveLength(10);
    for (const c of codes) expect(c).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
    expect(await api.recoveryStatus()).toMatchObject({ remaining: 10, total: 10 });
    // Mock sessiya cookie'ga yoziladi (import'dan keyin — sonner DOM'ni import paytida tekshiradi).
    vi.stubGlobal('document', { cookie: '' });
    await api.login('admin@zornavo.com', 'password', 'super_admin');
    await expect(api.verifyTotp('', 'nope')).rejects.toMatchObject({ code: 'MFA_INVALID_CODE' });
    await api.verifyTotp('', codes[0]!);
    expect((await api.recoveryStatus()).remaining).toBe(9);
    // Mock kechikishlari (haqiqiy taymerlar) jami ~4 s — yuklangan mashinada 5 s standart chegaraga yetadi.
  }, 30_000);

  it('foydalanuvchi 2FA holati — faqat soni, kodlar emas', async () => {
    const { mockApi } = await import('./mock-api');
    const api = mockApi();
    for (const id of ['u1', 'u2', 'u3', 'u4']) {
      const m = adminUserMfaSchema.parse(await api.userMfa(id));
      if (m.enabled) expect(typeof m.recoveryCodesRemaining).toBe('number');
      else
        expect(m).toEqual({
          enabled: false,
          recoveryCodesRemaining: null,
          recoveryCodesGeneratedAt: null,
        });
      expect(JSON.stringify(m)).not.toMatch(/[a-z0-9]{4}-[a-z0-9]{4}/);
    }
  });
});
