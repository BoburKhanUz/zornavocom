/**
 * Mock rejim UI'si uchun yengil konstantalar (namuna ma'lumotlarsiz). Mock kodi (mock-api.ts)
 * production build'ga kirmaydi; bu qiymatlar faqat `publicEnv.useMocks` bo'lganda ko'rsatiladi.
 */
export type Persona =
  'artist' | 'artist_signed' | 'label_owner' | 'label_viewer' | 'both' | 'pending' | 'listener';
export const PERSONAS: Persona[] = [
  'artist',
  'artist_signed',
  'label_owner',
  'label_viewer',
  'both',
  'pending',
  'listener',
];
/** Build vaqtidagi shart: production build'da literal bundle'ga ham tushmaydi. */
export const MOCK_OTP = process.env.ZORNAVO_MOCKS_COMPILED === 'true' ? '111111' : '';
