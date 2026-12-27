/**
 * Ommaviy (brauzerga chiqadigan) sozlamalar. Bu yerda HECH QACHON maxfiy kalit bo'lmaydi.
 * NEXT_PUBLIC_* qiymatlari build paytida kodga yoziladi.
 */
const isDev = process.env.NODE_ENV !== 'production';

export const env = {
  apiUrl: (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, ''),
  /**
   * Build vaqtidagi so'rov (xom qiymat). Faqat aniq "true" — mock; standart o'chiq. Yakuniy qaror
   * runtime-config.ts da (`resolveUseMocks`: productionda ruxsatsiz rad etiladi).
   */
  useMocksRaw: process.env.NEXT_PUBLIC_USE_MOCKS,
  mockLatencyMs: Number(process.env.NEXT_PUBLIC_MOCK_LATENCY_MS ?? 350),
  /** Cloudflare Turnstile ommaviy kaliti. Devda Cloudflare test kaliti (doim o'tadi). */
  turnstileSiteKey:
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || (isDev ? '1x00000000000000000000AA' : ''),
  googleClientId: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '',
  telegramBotName: process.env.NEXT_PUBLIC_TELEGRAM_BOT_NAME ?? '',
  /** Sign in with Apple JS: Services ID (ommaviy). */
  appleClientId: process.env.NEXT_PUBLIC_APPLE_CLIENT_ID ?? '',
  siteUrl: (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/$/, ''),
} as const;
