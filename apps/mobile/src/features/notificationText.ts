import type { TFunction } from 'i18next';
import type { ClientNotification } from '@zornavo/shared';

/**
 * Ilova ichidagi bildirishnoma matni: API `titleKey` (masalan `notifications.legal_update` yoki
 * `notifications.billing.renewed`) + `params` → joriy tilda `notifications.<kalit>_title/_body`
 * (`billing.renewed` → `notifications.billing.renewed_title`). Noma'lum kalit — umumiy matn.
 * ISO sanalar joriy tilda formatlanadi; yetishmagan o'rinbosarlar bo'sh qoladi.
 */
const KEY_RE = /^notifications\.([a-z0-9_]+(?:\.[a-z0-9_]+)?)$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

export function formatParam(v: unknown, locale?: string): string | number | null {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return null;
  if (ISO_DATE_RE.test(v)) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) {
      try {
        return new Intl.DateTimeFormat(locale ?? 'uz-Latn', { dateStyle: 'medium', ...(v.length === 10 ? { timeZone: 'UTC' } : {}) }).format(d);
      } catch {
        return v.slice(0, 10);
      }
    }
  }
  return v.slice(0, 300);
}

export function notificationText(
  n: Pick<ClientNotification, 'titleKey' | 'params'>,
  t: TFunction,
  locale?: string,
): { title: string; body: string | null } {
  const m = KEY_RE.exec(n.titleKey);
  const values: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(n.params ?? {})) {
    const f = formatParam(v, locale);
    if (f !== null) values[k] = f;
  }
  const key = m?.[1];
  const tt = t as unknown as (k: string, o?: Record<string, unknown>) => string;
  const exists = (k: string) => (t as unknown as { (k: string, o: { defaultValue: string }): string })(k, { defaultValue: '\u0000' }) !== '\u0000';
  // Yetishmagan `{{param}}` lar ko'rinib qolmasin.
  const render = (k: string) => tt(k, values).replace(/\{\{\s*\w+\s*\}\}/g, '');
  if (key && exists(`notifications.${key}_title`)) {
    const bodyKey = `notifications.${key}_body`;
    return { title: render(`notifications.${key}_title`), body: exists(bodyKey) ? render(bodyKey) : null };
  }
  return { title: tt('notifications.fallback'), body: null };
}
