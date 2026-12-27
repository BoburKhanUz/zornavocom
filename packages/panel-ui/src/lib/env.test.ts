import { afterEach, describe, expect, it } from 'vitest';
import {
  MockModeRefusedError,
  publicEnv,
  readServerRuntimeConfig,
  resolveUseMocks,
  setRuntimeConfig,
} from './env';

describe('resolveUseMocks (mock faqat aniq yoqilganda, productionda fail closed)', () => {
  it("standart — o'chiq (qiymat yo'q, bo'sh, noto'g'ri)", () => {
    expect(resolveUseMocks({ NODE_ENV: 'development' }, true)).toBe(false);
    expect(resolveUseMocks({ NODE_ENV: 'production' }, false)).toBe(false);
    expect(resolveUseMocks({ USE_MOCKS: '', NODE_ENV: 'development' }, true)).toBe(false);
    expect(resolveUseMocks({ USE_MOCKS: '1', NODE_ENV: 'development' }, true)).toBe(false);
    expect(resolveUseMocks({ USE_MOCKS: 'yes', NODE_ENV: 'development' }, true)).toBe(false);
  });

  it('USE_MOCKS=false NEXT_PUBLIC_USE_MOCKS dan ustun', () => {
    expect(
      resolveUseMocks(
        { USE_MOCKS: 'false', NEXT_PUBLIC_USE_MOCKS: 'true', NODE_ENV: 'development' },
        true,
      ),
    ).toBe(false);
  });

  it('devda aniq true bilan yoqiladi', () => {
    expect(resolveUseMocks({ USE_MOCKS: 'true', NODE_ENV: 'development' }, true)).toBe(true);
    expect(resolveUseMocks({ NEXT_PUBLIC_USE_MOCKS: 'true', NODE_ENV: 'test' }, true)).toBe(true);
  });

  it('productionda ALLOW_MOCKS_IN_PROD siz rad etiladi', () => {
    expect(() => resolveUseMocks({ USE_MOCKS: 'true', NODE_ENV: 'production' }, true)).toThrow(
      MockModeRefusedError,
    );
    expect(() =>
      resolveUseMocks(
        { USE_MOCKS: 'true', NODE_ENV: 'production', ALLOW_MOCKS_IN_PROD: '1' },
        true,
      ),
    ).toThrow(MockModeRefusedError);
  });

  it("mock kodi build'da bo'lmasa rad etiladi (ruxsat bo'lsa ham)", () => {
    expect(() =>
      resolveUseMocks(
        { USE_MOCKS: 'true', NODE_ENV: 'production', ALLOW_MOCKS_IN_PROD: 'true' },
        false,
      ),
    ).toThrow(/build/);
  });

  it('demo stend: ALLOW_MOCKS_IN_PROD=true va mock build', () => {
    expect(
      resolveUseMocks(
        { USE_MOCKS: 'true', NODE_ENV: 'production', ALLOW_MOCKS_IN_PROD: 'true' },
        true,
      ),
    ).toBe(true);
  });
});

describe('readServerRuntimeConfig / publicEnv', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('USE_MOCKS berilmasa — haqiqiy API', () => {
    delete process.env.USE_MOCKS;
    delete process.env.NEXT_PUBLIC_USE_MOCKS;
    expect(readServerRuntimeConfig().useMocks).toBe(false);
  });

  it('production + USE_MOCKS=true — xato (server ishlamaydi)', () => {
    process.env = { ...saved, NODE_ENV: 'production', USE_MOCKS: 'true' };
    delete process.env.ALLOW_MOCKS_IN_PROD;
    expect(() => readServerRuntimeConfig()).toThrow(MockModeRefusedError);
  });

  it("brauzer: mock kodi build'da bo'lmasa server useMocks=true desa ham false", () => {
    process.env = { ...saved, ZORNAVO_MOCKS_COMPILED: 'false' };
    setRuntimeConfig({
      apiUrl: 'https://api.example',
      cdnUrl: '',
      turnstileSiteKey: '',
      useMocks: true,
    });
    expect(publicEnv.useMocks).toBe(false);
  });
});
