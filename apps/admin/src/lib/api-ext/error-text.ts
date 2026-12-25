import { apiValidationText } from '@zornavo/panel-ui';
import { isKnownApiErrorCode } from '@zornavo/shared';
import { opsUz } from '@/messages/ext/ops';
import { errorCode } from '../errors';
import type { AdminKey } from '../i18n';

type Code = Exclude<keyof typeof opsUz.errors, 'generic'>;
const KNOWN = new Set(Object.keys(opsUz.errors).filter((k) => k !== 'generic'));

/**
 * API xatosini foydalanuvchi tilidagi matnga aylantiradi: avval admin'ga xos matn (`xOps.errors.*`),
 * keyin API'ning umumiy xato matnlari (`apiErrors.*`, @zornavo/shared), noma'lum kod — umumiy matn.
 */
export function errorText(
  e: unknown,
  t: (key: AdminKey, vars?: Record<string, string | number>) => string,
): string {
  const code = errorCode(e);
  // VALIDATION_ERROR: shared sxemaning xato kodi (masalan bank rekvizitlari: ACCOUNT_NUMBER_INVALID) — aniq matn, 4 tilda.
  const validation = apiValidationText(t as never, e);
  if (validation) return validation;
  if (code && KNOWN.has(code)) return t(`xOps.errors.${code as Code}`);
  if (code && isKnownApiErrorCode(code))
    return (t as unknown as (k: string) => string)(`apiErrors.${code}`);
  return t('xOps.errors.generic');
}
