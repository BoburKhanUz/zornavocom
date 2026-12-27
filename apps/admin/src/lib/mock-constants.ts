/**
 * Mock rejim UI'si uchun yengil konstantalar. Soxta TOTP'ni qabul qiladigan kod (mock-api.ts)
 * production build'ga kirmaydi; bu qiymatlar faqat `publicEnv.useMocks` bo'lganda ko'rsatiladi.
 */
export type Persona = 'moderator' | 'admin' | 'super_admin';
export const PERSONAS: Persona[] = ['moderator', 'admin', 'super_admin'];
/** Build vaqtidagi shart: production build'da literal bundle'ga ham tushmaydi. */
export const MOCK_TOTP = process.env.ZORNAVO_MOCKS_COMPILED === 'true' ? '111111' : '';
/** Login formasini faqat mock rejimda oldindan to'ldirish uchun demo ma'lumotlar. */
export const DEMO_LOGIN =
  process.env.ZORNAVO_MOCKS_COMPILED === 'true'
    ? { email: 'akmal@zornavo.com', password: 'demo-parol' }
    : { email: '', password: '' };
