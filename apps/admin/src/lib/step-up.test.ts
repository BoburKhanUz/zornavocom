import { describe, expect, it } from 'vitest';
import { stepUpSchema } from '@zornavo/shared';
import { adminStepUpBody } from './api';

/** Admin step-up: TOTP yoki bir martalik zaxira (tiklash) kod — API kontraktiga mos tana va mock xulqi. */
describe('admin step-up: zaxira (tiklash) kod', () => {
  it('adminStepUpBody: TOTP ham, zaxira kod ham `totp` usulida (API mfaCodeField ikkalasini qabul qiladi)', () => {
    expect(adminStepUpBody('123456')).toEqual({ method: 'totp', code: '123456' });
    // 2FA yoqilmagan xodim — parol bilan.
    expect(adminStepUpBody('Parol 1', 'password')).toEqual({
      method: 'password',
      password: 'Parol 1',
    });
    expect(adminStepUpBody(' abcd-efgh ')).toEqual({ method: 'totp', code: 'abcd-efgh' });
    expect(stepUpSchema.safeParse(adminStepUpBody('abcd-efgh')).success).toBe(true);
    expect(stepUpSchema.safeParse(adminStepUpBody('123456')).success).toBe(true);
  });

  it("mock: zaxira kod bir marta ishlaydi; noto'g'ri kod rad; qayta yaratilgach eskilari bekor", async () => {
    const { mockApi } = await import('./mock-api');
    const api = mockApi();
    expect(await api.stepUp('zzzz-zzzz', 'audit.export', 'recovery')).toBe(false);
    const codes = await api.regenerateRecoveryCodes();
    expect(await api.stepUp(codes[0]!, 'audit.export', 'recovery')).toBe(true);
    expect(await api.stepUp(codes[0]!, 'audit.export', 'recovery')).toBe(false);
    expect((await api.recoveryStatus()).remaining).toBe(codes.length - 1);
    // 6 xonali TOTP zaxira kod sifatida qabul qilinmaydi.
    expect(await api.stepUp('123456', 'audit.export', 'recovery')).toBe(false);
    const next = await api.regenerateRecoveryCodes();
    expect(await api.stepUp(codes[1]!, 'audit.export', 'recovery')).toBe(false);
    expect(await api.stepUp(next[0]!.toUpperCase(), 'audit.export', 'recovery')).toBe(true);
    // Oddiy TOTP yo'li o'zgarmagan.
    expect(await api.stepUp('123456', 'audit.export')).toBe(true);
  }, 30_000);
});
