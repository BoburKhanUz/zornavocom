import type { ClientNotification } from '@zornavo/shared';

/**
 * Ilova ichidagi bildirishnoma matni: API `titleKey` (masalan `notifications.legal_update` yoki
 * `notifications.billing.renewed`) + `params` qaytaradi, klient uni joriy tilda
 * `notifications.<kalit>.title/body` bo'yicha chiqaradi. Noma'lum kalit — umumiy matn.
 *
 * - Xabarda bor, lekin `params`da yo'q o'rinbosarlar bo'sh satr bilan to'ldiriladi (next-intl xato bermasin).
 * - ISO sana qiymatlari (`until`, `date`, `graceUntil`, `at` ...) joriy tilda formatlanadi.
 * - Natija oddiy matn: React uni escape qiladi (HTML sifatida talqin qilinmaydi).
 */
type Translate = {
  (key: string, values?: Record<string, string | number>): string;
  has(key: string): boolean;
  raw?(key: string): unknown;
};

const KEY_RE = /^notifications\.([a-z0-9_]+(?:\.[a-z0-9_]+)?)$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const PLACEHOLDER_RE = /\{(\w+)\}/g;

export function formatParam(v: unknown, locale?: string): string | number | null {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return null;
  if (ISO_DATE_RE.test(v)) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) {
      try {
        const dateOnly = v.length === 10;
        return new Intl.DateTimeFormat(locale ?? 'uz-Latn', {
          dateStyle: 'medium',
          ...(dateOnly ? { timeZone: 'UTC' } : {}),
        }).format(d);
      } catch {
        return v.slice(0, 10);
      }
    }
  }
  return v.slice(0, 300);
}

function fill(t: Translate, key: string, values: Record<string, string | number>): Record<string, string | number> {
  const raw = t.raw?.(key);
  if (typeof raw !== 'string') return values;
  const out = { ...values };
  for (const m of raw.matchAll(PLACEHOLDER_RE)) {
    const name = m[1];
    if (name && !(name in out)) out[name] = '';
  }
  return out;
}

export function notificationText(
  n: Pick<ClientNotification, 'titleKey' | 'params'>,
  t: Translate,
  locale?: string,
): { title: string; body: string | null } {
  const m = KEY_RE.exec(n.titleKey);
  const values: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(n.params ?? {})) {
    const f = formatParam(v, locale);
    if (f !== null) values[k] = f;
  }
  if (m && t.has(`${m[1]}.title`)) {
    const titleKey = `${m[1]}.title`;
    const bodyKey = `${m[1]}.body`;
    return {
      title: t(titleKey, fill(t, titleKey, values)),
      body: t.has(bodyKey) ? t(bodyKey, fill(t, bodyKey, values)) : null,
    };
  }
  return { title: t('fallback'), body: null };
}

/** "5 daqiqa oldin" kabi nisbiy vaqt; 7 kundan eski — sana. */
export function relativeTime(iso: string, locale: string, now = Date.now()): string | null {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return null;
  const sec = Math.round((ts - now) / 1000);
  const abs = Math.abs(sec);
  if (abs < 45) return null; // UI "hozirgina" ko'rsatadi
  try {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    if (abs < 3600) return rtf.format(Math.round(sec / 60), 'minute');
    if (abs < 86_400) return rtf.format(Math.round(sec / 3600), 'hour');
    if (abs < 7 * 86_400) return rtf.format(Math.round(sec / 86_400), 'day');
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString().slice(0, 10);
  }
}
