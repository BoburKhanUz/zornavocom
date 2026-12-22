import type { ClientNotification } from '@zornavo/shared';

/**
 * Ilova ichidagi bildirishnoma matni: API `titleKey` (masalan `notifications.legal_update`) + `params` qaytaradi,
 * klient uni joriy tilda `notifications.<kalit>.title/body` bo'yicha chiqaradi. Noma'lum kalit — umumiy matn.
 */
type Translate = { (key: string, values?: Record<string, string | number>): string; has(key: string): boolean };

const KEY_RE = /^notifications\.([a-z0-9_]+)$/;

export function notificationText(n: Pick<ClientNotification, 'titleKey' | 'params'>, t: Translate): { title: string; body: string | null } {
  const m = KEY_RE.exec(n.titleKey);
  const values: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(n.params ?? {})) if (typeof v === 'string' || typeof v === 'number') values[k] = v;
  if (m && t.has(`${m[1]}.title`)) {
    return { title: t(`${m[1]}.title`, values), body: t.has(`${m[1]}.body`) ? t(`${m[1]}.body`, values) : null };
  }
  return { title: t('fallback'), body: null };
}
