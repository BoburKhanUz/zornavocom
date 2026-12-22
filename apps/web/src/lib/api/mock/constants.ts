/** Mock rejim UI'si uchun yengil konstanta (namuna ma'lumotlarsiz; mock API production build'ga kirmaydi). */
// Build vaqtidagi shart: production build'da literal bundle'ga ham tushmaydi.
export const MOCK_OTP_CODE = process.env.ZORNAVO_MOCKS_COMPILED === 'true' ? '123456' : '';
/** Mock rejimda emaildagi havola tokeni (tasdiqlash / parolni tiklash). */
export const MOCK_EMAIL_TOKEN =
  process.env.ZORNAVO_MOCKS_COMPILED === 'true' ? 'mock-email-token-0123456789abcdefghijklmnop' : '';
