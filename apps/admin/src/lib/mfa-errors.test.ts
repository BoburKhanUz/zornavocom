import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '@zornavo/panel-ui';
import { enrolErrorKey, withBootstrapStepUp } from './mfa-errors';
import { dictionaries } from './i18n';

describe('enrolErrorKey', () => {
  it('yangi API kodlari uchun alohida xabarlar (4 tilda)', () => {
    for (const code of [
      'MFA_ENROLMENT_TOKEN_REQUIRED',
      'MFA_ENROLMENT_TOKEN_INVALID',
      'MFA_ALREADY_ENABLED',
    ]) {
      const key = enrolErrorKey(code);
      expect(key).not.toBe('auth.invalidCode');
      for (const loc of ['uz-Latn', 'uz-Cyrl', 'ru', 'en'] as const) {
        const v = key
          .split('.')
          .reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], dictionaries[loc]);
        expect(typeof v, `${loc}:${key}`).toBe('string');
      }
    }
    expect(enrolErrorKey('X')).toBe('auth.invalidCode');
  });
});

describe('withBootstrapStepUp', () => {
  const stepUpErr = new ApiRequestError(403, 'STEP_UP_REQUIRED', 'step up');
  it('bootstrap: STEP_UP_REQUIRED → parol bilan step-up va bir marta takrorlash', async () => {
    let calls = 0;
    const stepUps: string[] = [];
    const r = await withBootstrapStepUp(
      async () => {
        calls += 1;
        if (calls === 1) throw stepUpErr;
        return 'ok';
      },
      { password: 'Parol-12345678', stepUpPassword: async (p) => void stepUps.push(p) },
    );
    expect(r).toBe('ok');
    expect(calls).toBe(2);
    expect(stepUps).toEqual(['Parol-12345678']);
  });
  it('enrolment tokeni bilan yoki boshqa xatoda step-up qilinmaydi', async () => {
    const stepUpPassword = async () => {
      throw new Error('should not be called');
    };
    await expect(
      withBootstrapStepUp(
        async () => {
          throw stepUpErr;
        },
        { enrolToken: 'tok', password: 'p', stepUpPassword },
      ),
    ).rejects.toBe(stepUpErr);
    const other = new ApiRequestError(403, 'MFA_ENROLMENT_TOKEN_REQUIRED', 'x');
    await expect(
      withBootstrapStepUp(
        async () => {
          throw other;
        },
        { password: 'p', stepUpPassword },
      ),
    ).rejects.toBe(other);
  });
});
