/* global __dirname */
/**
 * Mock rejim assetlari (assets/mock-covers ~2 MB, assets/audio demo treklari) faqat mock bundle'ga kiradi.
 * Mock rejim build vaqtida aniqlanadi — `EXPO_PUBLIC_USE_MOCKS=true` (src/lib/env.ts bilan bir xil qoida; production
 * profilida app.config.ts buni taqiqlaydi). Yoqilmagan bo'lsa `src/api/mock/{coverAssets,audioAssets}` importi
 * bo'sh `*.stub.ts` ga yo'naltiriladi va statik `require()`lar bundle'ga (va APK/IPA'ga) tushmaydi.
 * Muhit o'zgarsa Metro qayta ishga tushirilishi kerak (`expo start --clear`).
 */
const path = require('node:path');

const MOCK_DIR = path.join(__dirname, 'src', 'api', 'mock');
const MOCK_ASSET_MODULES = new Set(['coverAssets', 'audioAssets']);

/** @param {Record<string, string | undefined>} env */
function mocksEnabled(env = process.env) {
  return (env.EXPO_PUBLIC_USE_MOCKS ?? '').trim().toLowerCase() === 'true';
}

/**
 * Metro `resolveRequest`: mock'siz build'da `src/api/mock/` ichidagi nisbiy `./coverAssets` / `./audioAssets`
 * importlarini stub fayllarga yo'naltiradi; qolgan hamma narsa — oldingi (yoki standart) resolver.
 */
function withMockAssetStubs(upstream, enabled) {
  return (context, moduleName, platform) => {
    if (!enabled && moduleName.startsWith('.')) {
      const name = path.basename(moduleName);
      if (
        MOCK_ASSET_MODULES.has(name) &&
        path.resolve(path.dirname(context.originModulePath), moduleName) ===
          path.join(MOCK_DIR, name)
      ) {
        return { type: 'sourceFile', filePath: path.join(MOCK_DIR, `${name}.stub.ts`) };
      }
    }
    return upstream
      ? upstream(context, moduleName, platform)
      : context.resolveRequest(context, moduleName, platform);
  };
}

module.exports = { MOCK_DIR, mocksEnabled, withMockAssetStubs };
