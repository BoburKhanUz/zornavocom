/* eslint-disable no-console */
/**
 * Yagona logger. Produksiya build'ida debug/info jim — tokenlar, telefon raqamlar va
 * so'rov tanalari hech qachon loglanmaydi. Xatolar keyinchalik Sentry'ga uzatiladi.
 */
const isDev = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';

const noop = () => {};

export const logger = {
  debug: isDev ? (...args: unknown[]) => console.debug('[zornavo]', ...args) : noop,
  info: isDev ? (...args: unknown[]) => console.info('[zornavo]', ...args) : noop,
  warn: isDev ? (...args: unknown[]) => console.warn('[zornavo]', ...args) : noop,
  error: (message: string, error?: unknown) => {
    if (isDev) console.error('[zornavo]', message, error);
    // TODO: Sentry.captureException(error, { extra: { message } })
  },
};

/** Produksiyada uchinchi tomon kutubxonalarining verbose loglarini o'chiradi. */
export function silenceConsoleInProduction(): void {
  if (isDev) return;
  console.log = noop;
  console.info = noop;
  console.debug = noop;
  console.trace = noop;
}

/** Telefon raqamni loglar/analitika uchun yashiradi: +998 90 *** ** 67 */
export function maskPhone(phone: string): string {
  const d = phone.replace(/\D/g, '');
  if (d.length < 4) return '***';
  return `+${d.slice(0, 5)}*****${d.slice(-2)}`;
}
