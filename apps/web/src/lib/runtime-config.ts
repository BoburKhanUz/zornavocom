import { env } from './env';
import { mocksCompiled, resolveUseMocks } from './mock-guard';

/**
 * Ish vaqtidagi (runtime) ommaviy sozlamalar.
 *
 * Muammo: NEXT_PUBLIC_* qiymatlari build paytida kodga "yopishib" qoladi, ya'ni bitta Docker image
 * staging va production uchun ishlatib bo'lmaydi. Yechim: server har so'rovda muhit o'zgaruvchilarini
 * o'qiydi (`readServerRuntimeConfig`), ildiz layout ularni prop orqali klientga uzatadi va
 * `<Providers>` render paytida `setClientRuntimeConfig` ni chaqiradi — har qanday API chaqiruvidan oldin.
 *
 * Bu yerda faqat OMMAVIY qiymatlar: maxfiy kalitlar hech qachon klientga uzatilmaydi.
 */
export type RuntimeConfig = {
  /** Brauzer API'ga murojaat qiladigan manzil (masalan https://api.zornavo.com). */
  apiUrl: string;
  useMocks: boolean;
  turnstileSiteKey: string;
  googleClientId: string;
  telegramBotName: string;
  appleClientId: string;
  siteUrl: string;
  cdnUrl: string;
};

const trimSlash = (s: string) => s.replace(/\/+$/, '');

/** Build vaqtidagi qiymatlar — runtime qiymat berilmasa zaxira (brauzerda faqat server config kelmaguncha). */
export const buildTimeConfig: RuntimeConfig = {
  apiUrl: env.apiUrl,
  // Brauzer zaxirasi: faqat mock kodi build'da bo'lsa va aniq yoqilgan bo'lsa.
  useMocks: env.useMocksRaw === 'true' && mocksCompiled(),
  turnstileSiteKey: env.turnstileSiteKey,
  googleClientId: env.googleClientId,
  telegramBotName: env.telegramBotName,
  appleClientId: env.appleClientId,
  siteUrl: env.siteUrl,
  cdnUrl: trimSlash(process.env.NEXT_PUBLIC_CDN_URL ?? ''),
};

/**
 * `process.env[name]` — hisoblangan kalit; bundler uni build paytida almashtirmaydi,
 * shuning uchun konteyner ishga tushgandagi qiymat o'qiladi. Faqat serverda chaqiriladi.
 */
function runtimeEnv(name: string): string | undefined {
  if (typeof process === 'undefined') return undefined;
  const value = process.env[name];
  return value === undefined || value === '' ? undefined : value;
}

export function readServerRuntimeConfig(): RuntimeConfig {
  const b = buildTimeConfig;
  // Runtime qiymat ustun; bo'lmasa build vaqtidagi xom qiymat. Productionda ruxsatsiz true — xato.
  const mocks = runtimeEnv('NEXT_PUBLIC_USE_MOCKS') ?? runtimeEnv('USE_MOCKS') ?? env.useMocksRaw;
  return {
    apiUrl: trimSlash(runtimeEnv('NEXT_PUBLIC_API_URL') ?? b.apiUrl),
    useMocks: resolveUseMocks(mocks, process.env as Record<string, string | undefined>),
    turnstileSiteKey: runtimeEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY') ?? b.turnstileSiteKey,
    googleClientId: runtimeEnv('NEXT_PUBLIC_GOOGLE_CLIENT_ID') ?? b.googleClientId,
    telegramBotName: runtimeEnv('NEXT_PUBLIC_TELEGRAM_BOT_NAME') ?? b.telegramBotName,
    appleClientId: runtimeEnv('NEXT_PUBLIC_APPLE_CLIENT_ID') ?? b.appleClientId,
    siteUrl: trimSlash(runtimeEnv('NEXT_PUBLIC_SITE_URL') ?? b.siteUrl),
    cdnUrl: trimSlash(runtimeEnv('NEXT_PUBLIC_CDN_URL') ?? b.cdnUrl),
  };
}

/** SSR so'rovlari API'ga ichki tarmoq orqali boradi (API_INTERNAL_URL), bo'lmasa ommaviy manzil. */
export function serverApiBaseUrl(): string {
  return trimSlash(runtimeEnv('API_INTERNAL_URL') ?? readServerRuntimeConfig().apiUrl);
}

let clientConfig: RuntimeConfig | null = null;

export function setClientRuntimeConfig(config: RuntimeConfig): void {
  // Mock kodi build'da bo'lmasa, server nima desa ham haqiqiy API ishlatiladi.
  clientConfig = { ...config, useMocks: config.useMocks && mocksCompiled() };
}

/** Joriy muhit uchun sozlamalar: serverda — env'dan, brauzerda — server uzatgan qiymatlar. */
export function getRuntimeConfig(): RuntimeConfig {
  if (typeof window === 'undefined') return readServerRuntimeConfig();
  return clientConfig ?? buildTimeConfig;
}
