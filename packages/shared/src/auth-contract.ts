/**
 * Auth transport kelishuvi: API, web, studio va admin aynan shu nomlardan foydalanadi.
 * Qiymatlarni faqat shu yerda o'zgartiring.
 */
export const AUTH_COOKIES = {
  access: 'zv_at',
  refresh: 'zv_rt',
  csrf: 'zv_csrf',
} as const;

/** HTTP sarlavhalari (kichik harfda; fetch/Fastify uchun registr ahamiyatsiz). */
export const AUTH_HEADERS = {
  csrf: 'x-csrf-token',
  /** Brauzer klientlari doim `cookie` yuboradi: tokenlar JSON'da emas, httpOnly cookie'da qaytadi. */
  transport: 'x-auth-transport',
  deviceId: 'x-device-id',
  requestId: 'x-request-id',
  /**
   * Klient turi: `web` (zornavo.com), `ios` / `android` (mobil ilova). API "faqat akkaunt bilan" doirasini
   * (`guest_access_web` / `guest_access_mobile`) shu sarlavhadan aniqlaydi; yo'q yoki noma'lum — `web`.
   */
  clientPlatform: 'x-client-platform',
} as const;

export const AUTH_TRANSPORT_COOKIE = 'cookie';
