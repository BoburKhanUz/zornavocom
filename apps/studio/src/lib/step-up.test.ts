import { describe, expect, it } from 'vitest';
import { stepUpSchema } from '@zornavo/shared';
import { stepUpBody } from './api';
import { mockApi } from './mock-api';

/** Studio step-up: SMS (2FA o'chiq), TOTP yoki zaxira (tiklash) kod — API kontraktiga mos tana va mock xulqi. */
describe('studio step-up: zaxira (tiklash) kod', () => {
  it('stepUpBody: sms → sms; totp va recovery → totp (API zaxira kodni mfaCodeField orqali qabul qiladi)', () => {
    expect(stepUpBody('123456', 'sms')).toEqual({ method: 'sms', code: '123456' });
    expect(stepUpBody('123456', 'totp')).toEqual({ method: 'totp', code: '123456' });
    expect(stepUpBody('abcd-efgh', 'recovery')).toEqual({ method: 'totp', code: 'abcd-efgh' });
    expect(stepUpSchema.safeParse(stepUpBody('abcd-efgh', 'recovery')).success).toBe(true);
    // SMS usuli zaxira kodni qabul qilmaydi — shuning uchun recovery hech qachon sms bilan yuborilmaydi.
    expect(stepUpSchema.safeParse({ method: 'sms', code: 'abcd-efgh' }).success).toBe(false);
  });

  it("mock: zaxira kod faqat 2FA yoqilganda va bir marta ishlaydi; noto'g'ri kod rad", async () => {
    const api = mockApi();
    expect(await api.stepUp('abcd-efgh', 'bank.update', 'recovery')).toBe(false);
    await api.totpSetup();
    const codes = await api.totpEnable('123456');
    expect(await api.stepUp('zzzz-zzzz', 'bank.update', 'recovery')).toBe(false);
    expect(await api.stepUp(codes[0]!, 'bank.update', 'recovery')).toBe(true);
    expect(await api.stepUp(codes[0]!, 'bank.update', 'recovery')).toBe(false);
    expect((await api.recoveryStatus()).remaining).toBe(codes.length - 1);
    // Qayta yaratilgach eski kodlar bekor.
    const next = await api.regenerateRecoveryCodes();
    expect(await api.stepUp(codes[1]!, 'bank.update', 'recovery')).toBe(false);
    expect(await api.stepUp(next[0]!, 'bank.update', 'recovery')).toBe(true);
    // Oddiy kod yo'li o'zgarmagan.
    expect(await api.stepUp('123456', 'bank.update', 'totp')).toBe(true);
  }, 30_000);
});
