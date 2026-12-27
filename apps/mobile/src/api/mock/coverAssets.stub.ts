/**
 * Mock rejimisiz build (EXPO_PUBLIC_USE_MOCKS != true) uchun `coverAssets.ts` o'rnini bosadi (metro.config.js):
 * mock muqova rasmlari bundle'ga kirmaydi. Mock server bu build'da ishlamaydi; `mockCoverUrl` baribir chaqirilsa —
 * zaxira https URL qaytaradi.
 */
export const COVER_MODULES: readonly number[] = [];
