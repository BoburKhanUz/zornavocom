import { opsUz } from '@/messages/ext/ops';
import { errorCode } from '../errors';
import type { AdminKey } from '../i18n';

type Code = Exclude<keyof typeof opsUz.errors, 'generic'>;
const KNOWN = new Set(Object.keys(opsUz.errors).filter((k) => k !== 'generic'));

/** API xatosini foydalanuvchi tilidagi matnga aylantiradi (ma'lum kodlar — i18n, qolganlari — umumiy matn). */
export function errorText(e: unknown, t: (key: AdminKey, vars?: Record<string, string | number>) => string): string {
  const code = errorCode(e);
  return code && KNOWN.has(code) ? t(`xOps.errors.${code as Code}`) : t('xOps.errors.generic');
}
