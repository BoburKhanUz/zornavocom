/**
 * Mock rejimi demo audio fayllari. FAQAT mock bundle'ga kiradi: `EXPO_PUBLIC_USE_MOCKS` yoqilmagan build'da
 * metro.config.js uni `audioAssets.stub.ts` bilan almashtiradi.
 */
export const DEMO_AUDIO_MODULES: readonly number[] = [
  require('../../../assets/audio/demo-1.mp3'),
  require('../../../assets/audio/demo-2.mp3'),
  require('../../../assets/audio/demo-3.mp3'),
];
