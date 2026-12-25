import { describe, expect, it } from 'vitest';
import { mfaRecoveryStatusSchema } from '@zornavo/shared';
import { mockApi } from './mock-api';

/** W35: studio mock — 2FA yoqilganda zaxira kodlar beriladi, holat va qayta yaratish API kontraktiga mos. */
describe('studio mock: zaxira kodlar', () => {
  it("2FA o'chiq — kodlar yo'q va qayta yaratib bo'lmaydi; yoqilgach — 10 ta, qayta yaratish eskisini almashtiradi", async () => {
    const api = mockApi();
    expect(mfaRecoveryStatusSchema.parse(await api.recoveryStatus())).toMatchObject({
      mfaEnabled: false,
      remaining: 0,
      total: 0,
    });
    await expect(api.regenerateRecoveryCodes()).rejects.toMatchObject({ code: 'MFA_NOT_ENROLLED' });
    await api.totpSetup();
    const first = await api.totpEnable('123456');
    expect(first).toHaveLength(10);
    for (const c of first) expect(c).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
    expect(await api.recoveryStatus()).toMatchObject({
      mfaEnabled: true,
      remaining: 10,
      total: 10,
      generatedAt: expect.any(String),
    });
    const next = await api.regenerateRecoveryCodes();
    expect(next.some((c) => first.includes(c))).toBe(false);
    await api.totpDisable();
    expect(await api.recoveryStatus()).toMatchObject({ mfaEnabled: false, total: 0 });
  }, 30_000);
});
