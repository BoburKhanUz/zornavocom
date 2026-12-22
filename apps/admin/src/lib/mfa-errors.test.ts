import { describe, expect, it } from 'vitest';
import { enrolErrorKey } from './mfa-errors';
import { dictionaries } from './i18n';

describe('enrolErrorKey', () => {
  it('yangi API kodlari uchun alohida xabarlar (4 tilda)', () => {
    for (const code of ['MFA_ENROLMENT_TOKEN_REQUIRED', 'MFA_ENROLMENT_TOKEN_INVALID', 'MFA_ALREADY_ENABLED']) {
      const key = enrolErrorKey(code);
      expect(key).not.toBe('auth.invalidCode');
      for (const loc of ['uz-Latn', 'uz-Cyrl', 'ru', 'en'] as const) {
        const v = key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], dictionaries[loc]);
        expect(typeof v, `${loc}:${key}`).toBe('string');
      }
    }
    expect(enrolErrorKey('X')).toBe('auth.invalidCode');
  });
});
