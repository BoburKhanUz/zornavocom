/**
 * Mock muqovalar va demo audio faqat mock bundle'da: metro.config.js EXPO_PUBLIC_USE_MOCKS yoqilmagan build'da
 * `src/api/mock/{coverAssets,audioAssets}` ni bo'sh stub'ga almashtiradi (prod APK/IPA'ga ~2.5 MB tushmaydi).
 */
import fs from 'node:fs';
import path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { MOCK_DIR, mocksEnabled, withMockAssetStubs } = require('../../metro-mock-assets') as {
  MOCK_DIR: string;
  mocksEnabled: (env?: Record<string, string | undefined>) => boolean;
  withMockAssetStubs: (
    upstream: ((ctx: unknown, name: string, platform: string | null) => unknown) | undefined,
    enabled: boolean,
  ) => (
    ctx: { originModulePath: string; resolveRequest?: unknown },
    name: string,
    platform: string | null,
  ) => unknown;
};

const covers = path.join(MOCK_DIR, 'covers.ts');
const audio = path.join(MOCK_DIR, 'audio.ts');

describe("metro: mock assetlar faqat EXPO_PUBLIC_USE_MOCKS=true build'da", () => {
  it('mocksEnabled — src/lib/env.ts bilan bir xil qoida (faqat aniq "true")', () => {
    expect(mocksEnabled({ EXPO_PUBLIC_USE_MOCKS: 'true' })).toBe(true);
    expect(mocksEnabled({ EXPO_PUBLIC_USE_MOCKS: ' TRUE ' })).toBe(true);
    expect(mocksEnabled({ EXPO_PUBLIC_USE_MOCKS: 'false' })).toBe(false);
    expect(mocksEnabled({ EXPO_PUBLIC_USE_MOCKS: '1' })).toBe(false);
    expect(mocksEnabled({})).toBe(false);
  });

  it("mock'siz: mock papkasidagi ./coverAssets va ./audioAssets — stub; qolganlari oldingi resolver'ga", () => {
    const upstream = jest.fn(() => ({ type: 'upstream' }));
    const resolve = withMockAssetStubs(upstream, false);
    expect(resolve({ originModulePath: covers }, './coverAssets', 'android')).toEqual({
      type: 'sourceFile',
      filePath: path.join(MOCK_DIR, 'coverAssets.stub.ts'),
    });
    expect(resolve({ originModulePath: audio }, './audioAssets', 'ios')).toEqual({
      type: 'sourceFile',
      filePath: path.join(MOCK_DIR, 'audioAssets.stub.ts'),
    });
    expect(upstream).not.toHaveBeenCalled();
    // Boshqa papkadagi xuddi shu nomli modul va boshqa importlar tegilmaydi.
    expect(
      resolve(
        { originModulePath: path.join(MOCK_DIR, '..', 'index.ts') },
        './coverAssets',
        'android',
      ),
    ).toEqual({ type: 'upstream' });
    expect(resolve({ originModulePath: covers }, './coverPalette', 'android')).toEqual({
      type: 'upstream',
    });
    expect(resolve({ originModulePath: covers }, 'expo-asset', 'android')).toEqual({
      type: 'upstream',
    });
  });

  it('mock rejimda (preview/dev demo) — hech narsa almashtirilmaydi', () => {
    const upstream = jest.fn(() => ({ type: 'upstream' }));
    expect(
      withMockAssetStubs(upstream, true)({ originModulePath: covers }, './coverAssets', 'android'),
    ).toEqual({ type: 'upstream' });
    const ctxResolve = jest.fn(() => ({ type: 'default' }));
    expect(
      withMockAssetStubs(undefined, true)(
        { originModulePath: covers, resolveRequest: ctxResolve },
        './coverAssets',
        'android',
      ),
    ).toEqual({ type: 'default' });
  });

  it('stub va haqiqiy modullar bir xil eksportga ega; haqiqiy fayllar diskda bor', () => {
    const real = fs.readFileSync(path.join(MOCK_DIR, 'coverAssets.ts'), 'utf8');
    const files = [...real.matchAll(/require\('([^']+)'\)/g)].map((m) =>
      path.resolve(MOCK_DIR, m[1]!),
    );
    expect(files).toHaveLength(40);
    for (const f of files) expect(fs.existsSync(f)).toBe(true);
    const realAudio = fs.readFileSync(path.join(MOCK_DIR, 'audioAssets.ts'), 'utf8');
    for (const m of realAudio.matchAll(/require\('([^']+)'\)/g))
      expect(fs.existsSync(path.resolve(MOCK_DIR, m[1]!))).toBe(true);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    expect(require('@/api/mock/coverAssets.stub').COVER_MODULES).toEqual([]);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    expect(require('@/api/mock/audioAssets.stub').DEMO_AUDIO_MODULES).toEqual([]);
  });
});

describe("mock'siz build: mockCoverUrl / demoAudioUrl zaxira URL qaytaradi (yiqilmaydi)", () => {
  beforeEach(() => jest.resetModules());

  it('stub bilan', () => {
    jest.doMock('@/api/mock/coverAssets', () => jest.requireActual('@/api/mock/coverAssets.stub'));
    jest.doMock('@/api/mock/audioAssets', () => jest.requireActual('@/api/mock/audioAssets.stub'));
    const { mockCoverUrl, MOCK_COVER_COUNT } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@/api/mock/covers') as typeof import('@/api/mock/covers');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { demoAudioUrl } = require('@/api/mock/audio') as typeof import('@/api/mock/audio');
    expect(MOCK_COVER_COUNT).toBe(40);
    expect(mockCoverUrl(0)).toBe('https://zornavo.com/mock-covers/c01.jpg');
    expect(mockCoverUrl(41)).toBe('https://zornavo.com/mock-covers/c02.jpg');
    expect(demoAudioUrl(4)).toBe('https://zornavo.com/demo/2.mp3');
  });

  it('haqiqiy modul bilan muqovalar soni MOCK_COVER_COUNT ga teng', () => {
    jest.dontMock('@/api/mock/coverAssets');
    const { COVER_MODULES } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@/api/mock/coverAssets') as typeof import('@/api/mock/coverAssets');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { MOCK_COVER_COUNT } = require('@/api/mock/covers') as typeof import('@/api/mock/covers');
    expect(COVER_MODULES).toHaveLength(MOCK_COVER_COUNT);
  });
});
