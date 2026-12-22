import type { TFunction } from 'i18next';
import type { ClientNotification } from '@zornavo/shared';

/**
 * Ilova ichidagi bildirishnoma matni: API `titleKey` (masalan `notifications.legal_update` yoki
 * `notifications.billing.renewed`) + `params` → joriy tilda `notifications.<kalit>_title/_body`
 * (`billing.renewed` → `notifications.billing_renewed_title`). Noma'lum kalit — umumiy matn.
 * ISO sanalar joriy tilda formatlanadi; yetishmagan o'rinbosarlar bo'sh qoladi.
 */
const KEY_RE = /^notifications\.([a-z0-9_]+(?:\.[a-z0-9_]+)?)$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

const UZ_MONTHS: Record<'uz-Latn' | 'uz-Cyrl', readonly string[]> = {
  'uz-Latn': ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'],
  'uz-Cyrl': ['январ', 'феврал', 'март', 'апрел', 'май', 'июн', 'июл', 'август', 'сентабр', 'октабр', 'ноябр', 'декабр'],
};

/** Sana (Toshkent vaqti). O'zbek tillari uchun o'z formatimiz — Hermes/ICU'da `uz` ma'lumoti to'liq emas. */
export function formatDateParam(iso: string, locale = 'uz-Latn'): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  // Faqat sana (`2027-01-25`) — UTC kun; vaqt bilan — Toshkent (UTC+5, yozgi vaqt yo'q).
  const t = iso.length === 10 ? d : new Date(d.getTime() + 5 * 3600_000);
  const [y, m, day] = [t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()];
  if (locale === 'uz-Latn' || locale === 'uz-Cyrl') return `${day}-${UZ_MONTHS[locale][m]}, ${y}`;
  try {
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m, day))).replace(/\s*г\.$/, '');
  } catch {
    return `${String(day).padStart(2, '0')}.${String(m + 1).padStart(2, '0')}.${y}`;
  }
}

export function formatParam(v: unknown, locale?: string): string | number | null {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return null;
  if (ISO_DATE_RE.test(v)) {
    const f = formatDateParam(v, locale);
    if (f) return f;
  }
  return v.slice(0, 300);
}

export type RelativeTime = { kind: 'justNow' } | { kind: 'minutes' | 'hours' | 'days'; count: number } | { kind: 'yesterday' } | { kind: 'date'; text: string };

/** Nisbiy vaqt (matn — i18n kalitlari bilan `inbox.ago.*`); 7 kundan eski — sana. */
export function relativeTime(iso: string, locale: string, now = Date.now()): RelativeTime {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return { kind: 'justNow' };
  const sec = Math.max(0, Math.round((now - ts) / 1000));
  if (sec < 60) return { kind: 'justNow' };
  if (sec < 3600) return { kind: 'minutes', count: Math.floor(sec / 60) };
  if (sec < 86_400) return { kind: 'hours', count: Math.floor(sec / 3600) };
  const days = Math.floor(sec / 86_400);
  if (days === 1) return { kind: 'yesterday' };
  if (days < 7) return { kind: 'days', count: days };
  return { kind: 'date', text: formatDateParam(iso, locale) ?? iso.slice(0, 10) };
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
  // Mobil lug'at ikki darajali: `billing.renewed` → `notifications.billing_renewed_title`.
  const key = m?.[1]?.replace('.', '_');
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
