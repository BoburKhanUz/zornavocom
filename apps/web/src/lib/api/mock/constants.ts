/** Mock rejim UI'si uchun yengil konstanta (namuna ma'lumotlarsiz; mock API production build'ga kirmaydi). */
// Build vaqtidagi shart: production build'da literal bundle'ga ham tushmaydi.
export const MOCK_OTP_CODE = process.env.ZORNAVO_MOCKS_COMPILED === 'true' ? '123456' : '';
/** Mock rejimda emaildagi havola tokeni (tasdiqlash / parolni tiklash). */
export const MOCK_EMAIL_TOKEN =
  process.env.ZORNAVO_MOCKS_COMPILED === 'true'
    ? 'mock-email-token-0123456789abcdefghijklmnop'
    : '';
/**
 * Mock rejimda 2FA (SEC2-N01) oqimini sinash uchun akkaunt: shu email bilan kirilsa sessiya `mfaRequired` holatida ochiladi
 * va har qanday so'rov `403 MFA_REQUIRED` qaytaradi, `MOCK_OTP_CODE` (yoki `demo-code`) bilan tasdiqlanguncha.
 */
export const MOCK_MFA_EMAIL =
  process.env.ZORNAVO_MOCKS_COMPILED === 'true' ? 'mfa@zornavo.com' : '';
