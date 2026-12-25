import type { ClientNotification } from '@zornavo/shared';
import { formatDate } from './utils/format';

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
const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const PLACEHOLDER_RE = /\{(\w+)\}/g;

export function formatParam(v: unknown, locale?: string): string | number | null {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return null;
  if (ISO_DATE_RE.test(v)) {
    const text = formatDate(v, locale ?? 'uz-Latn');
    if (text) return text;
  }
  return v.slice(0, 300);
}

function fill(
  t: Translate,
  key: string,
  values: Record<string, string | number>,
): Record<string, string | number> {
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

/**
 * Nisbiy vaqt (UI i18n bilan matnga aylantiradi: ko'p brauzerlarda `uz` uchun ICU RelativeTimeFormat yo'q).
 * 7 kundan eski — sana (`formatDate`, o'zbek tillari uchun o'z formatimiz).
 */
export type RelativeTime =
  | { kind: 'justNow' }
  | { kind: 'minutes' | 'hours' | 'days'; count: number }
  | { kind: 'yesterday' }
  | { kind: 'date'; text: string };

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
  return { kind: 'date', text: formatDate(iso, locale) };
}
