import type { TFunction } from 'i18next';
import type { ClientNotification } from '@zornavo/shared';

/**
 * Ilova ichidagi bildirishnoma matni: API `titleKey` (masalan `notifications.legal_update`) + `params` →
 * joriy tilda `notifications.<kalit>.title/body`. Noma'lum kalit — umumiy matn.
 */
export function notificationText(n: Pick<ClientNotification, 'titleKey' | 'params'>, t: TFunction): { title: string; body: string | null } {
  const m = /^notifications\.([a-z0-9_]+)$/.exec(n.titleKey);
  const values: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(n.params ?? {})) if (typeof v === 'string' || typeof v === 'number') values[k] = v;
  const key = m?.[1];
  const tt = t as unknown as (k: string, o?: Record<string, unknown>) => string;
  const exists = (k: string) => (t as unknown as { (k: string, o: { defaultValue: string }): string })(k, { defaultValue: '\u0000' }) !== '\u0000';
  // Mobil lug'at ikki darajali: `notifications.<kalit>_title` / `_body`.
  if (key && exists(`notifications.${key}_title`)) {
    const bodyKey = `notifications.${key}_body`;
    return { title: tt(`notifications.${key}_title`, values), body: exists(bodyKey) ? tt(bodyKey, values) : null };
  }
  return { title: tt('notifications.fallback'), body: null };
}
