import { describe, expect, it } from 'vitest';
import { MockModeRefusedError, resolveUseMocks } from './mock-guard';

describe('resolveUseMocks (web)', () => {
  it("standart — o'chiq", () => {
    expect(resolveUseMocks(undefined, { NODE_ENV: 'development' }, true)).toBe(false);
    expect(resolveUseMocks('false', { NODE_ENV: 'production' }, false)).toBe(false);
    expect(resolveUseMocks('1', { NODE_ENV: 'development' }, true)).toBe(false);
  });
  it('devda aniq true bilan', () => {
    expect(resolveUseMocks('true', { NODE_ENV: 'development' }, true)).toBe(true);
  });
  it('productionda ruxsatsiz — rad (fail closed)', () => {
    expect(() => resolveUseMocks('true', { NODE_ENV: 'production' }, true)).toThrow(
      MockModeRefusedError,
    );
  });
  it("mock kodi build'da yo'q bo'lsa — rad", () => {
    expect(() =>
      resolveUseMocks('true', { NODE_ENV: 'production', ALLOW_MOCKS_IN_PROD: 'true' }, false),
    ).toThrow(MockModeRefusedError);
  });
  it('demo stend: ruxsat + mock build', () => {
    expect(
      resolveUseMocks('true', { NODE_ENV: 'production', ALLOW_MOCKS_IN_PROD: 'true' }, true),
    ).toBe(true);
  });
});
