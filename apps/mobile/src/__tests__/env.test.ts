import { MockModeRefusedError, resolveMobileUseMocks } from '@/lib/env';

describe('resolveMobileUseMocks (mock rejim faqat aniq yoqilganda)', () => {
  it('standart o\u2019chiq', () => {
    expect(resolveMobileUseMocks(undefined, 'development')).toBe(false);
    expect(resolveMobileUseMocks('', 'development')).toBe(false);
    expect(resolveMobileUseMocks('1', 'development')).toBe(false);
    expect(resolveMobileUseMocks('false', 'production')).toBe(false);
  });

  it('dev/preview profilida aniq "true" bilan yoqiladi', () => {
    expect(resolveMobileUseMocks('true', 'development')).toBe(true);
    expect(resolveMobileUseMocks('TRUE', undefined)).toBe(true);
    expect(resolveMobileUseMocks('true', 'preview')).toBe(true);
  });

  it('production profilida rad etiladi (fail closed)', () => {
    expect(() => resolveMobileUseMocks('true', 'production')).toThrow(MockModeRefusedError);
  });
});
