/**
 * Ommaviy sozlamalar. Bitta Docker image staging va production'ga xizmat qilishi uchun qiymatlar
 * ishga tushish vaqtida serverdan o'qiladi (API_URL, CDN_URL, TURNSTILE_SITE_KEY, USE_MOCKS) va
 * root layout orqali brauzerga uzatiladi. NEXT_PUBLIC_* — faqat lokal ishlab chiqish uchun zaxira.
 */
export interface RuntimeConfig {
  apiUrl: string;
  cdnUrl: string;
  turnstileSiteKey: string;
  useMocks: boolean;
}

let runtime: RuntimeConfig | null = null;

/** Faqat serverda (layout, middleware): muhit o'zgaruvchilarini ishga tushish vaqtida o'qiydi. */
export function readServerRuntimeConfig(): RuntimeConfig {
  const env = process.env;
  return {
    apiUrl: env['API_URL'] || env.NEXT_PUBLIC_API_URL || 'http://localhost:4000',
    cdnUrl: env['CDN_URL'] || env.NEXT_PUBLIC_CDN_URL || '',
    turnstileSiteKey: env['TURNSTILE_SITE_KEY'] || env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '',
    useMocks: (env['USE_MOCKS'] || env.NEXT_PUBLIC_USE_MOCKS || 'true') !== 'false',
  };
}

/** Brauzerda: server layout uzatgan konfiguratsiyani o'rnatadi (birinchi renderdan oldin). */
export function setRuntimeConfig(c: RuntimeConfig) {
  runtime = c;
}

function current(): RuntimeConfig {
  if (runtime) return runtime;
  return {
    apiUrl: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000',
    cdnUrl: process.env.NEXT_PUBLIC_CDN_URL ?? '',
    turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '',
    useMocks: (process.env.NEXT_PUBLIC_USE_MOCKS ?? 'true') !== 'false',
  };
}

export const publicEnv = {
  get apiUrl() {
    return current().apiUrl;
  },
  get cdnUrl() {
    return current().cdnUrl;
  },
  get turnstileSiteKey() {
    return current().turnstileSiteKey;
  },
  /** Mock rejim: API tayyor bo'lmaguncha panellar mustaqil ishlaydi. Standart — yoqilgan. */
  get useMocks() {
    return current().useMocks;
  },
};
