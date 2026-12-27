/**
 * Serverda (NODE_ENV=production va APP_ENV=staging|production) foydalanuvchiga boradigan havola `localhost` ga qarab
 * qolmasin: o'zgaruvchi unutilsa standart dev qiymati jimgina ishlatilardi (to'lovdan qaytish, email va SMS havolalari).
 */
export function localUrlKeys(env: Record<string, unknown>, keys: readonly string[]): string[] {
  if (env.NODE_ENV !== 'production' || !['staging', 'production'].includes(String(env.APP_ENV)))
    return [];
  return keys.filter((k) =>
    /^https?:\/\/(localhost|127\.|\[::1\]|0\.0\.0\.0)/i.test(String(env[k] ?? '')),
  );
}

export const LOCAL_URL_MESSAGE =
  "serverda localhost bo'lishi mumkin emas — haqiqiy https manzilni bering";

export function assertNoLocalUrls(env: Record<string, unknown>, keys: readonly string[]): void {
  const bad = localUrlKeys(env, keys);
  if (bad.length) throw new Error(`${bad.join(', ')}: ${LOCAL_URL_MESSAGE}`);
}
