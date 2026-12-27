import { createHash } from 'node:crypto';

/**
 * SEC2-N04: SMS webhook replay himoyasi.
 * - Gateway vaqt tamg'asi yuborsa (sarlavha `X-Timestamp` / `X-Webhook-Timestamp` yoki imzolangan tanadagi
 *   `timestamp`), u server vaqtidan ±5 daqiqadan ko'p farq qilsa rad etiladi. Hozirgi OnlineGroup protokolida
 *   vaqt tamg'asi yo'q (docs/SMS.md) — u holda bu tekshiruv o'tkazib yuboriladi.
 * - Muvaffaqiyatli qayta ishlangan hodisa Redis'da belgilanadi: hodisa ID'si (`X-Event-Id` / `X-Webhook-Id` /
 *   tanadagi `event_id`) yoki imzo xeshi bo'yicha, TTL bilan. Aynan shu hodisa qayta kelsa — `duplicate`.
 */
export const SMS_WEBHOOK_REPLAY_WINDOW_SEC = 5 * 60;
export const SMS_WEBHOOK_SEEN_TTL_SEC = 7 * 86_400;

const TS_HEADERS = ['x-timestamp', 'x-webhook-timestamp'] as const;
const ID_HEADERS = ['x-event-id', 'x-webhook-id'] as const;

type Headers = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined): string | undefined =>
  (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/** Unix soniya, millisoniya yoki ISO 8601 → ms. Tanib bo'lmasa `NaN`. */
export function parseWebhookTimestamp(v: string | number): number {
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(v)) {
    const n = Number(v);
    if (!Number.isFinite(n)) return NaN;
    return n < 1e12 ? n * 1000 : n;
  }
  return Date.parse(v);
}

/** Gateway bergan vaqt tamg'asi (sarlavha ustun, keyin tana). Yo'q bo'lsa `undefined`. */
export function webhookTimestamp(
  headers: Headers,
  body: { timestamp?: string | number | null },
): string | number | undefined {
  for (const h of TS_HEADERS) {
    const v = first(headers[h]);
    if (v) return v;
  }
  return body.timestamp ?? undefined;
}

/** `true` — vaqt tamg'asi yo'q yoki oyna ichida. */
export function timestampWithinWindow(
  ts: string | number | undefined,
  now = Date.now(),
  windowSec = SMS_WEBHOOK_REPLAY_WINDOW_SEC,
): boolean {
  if (ts === undefined || ts === '') return true;
  const ms = parseWebhookTimestamp(ts);
  return Number.isFinite(ms) && Math.abs(now - ms) <= windowSec * 1000;
}

/** Redis kaliti: hodisa ID'si bo'lsa shu, aks holda imzo xeshi. */
export function webhookSeenKey(
  provider: string,
  headers: Headers,
  body: { event_id?: string | null },
  signature: string,
): string {
  let id: string | undefined;
  for (const h of ID_HEADERS) id ??= first(headers[h]);
  id ??= body.event_id ?? undefined;
  const part = id
    ? `id:${createHash('sha256').update(id).digest('hex')}`
    : `sig:${createHash('sha256').update(signature.toLowerCase()).digest('hex')}`;
  return `sms:wh:${provider}:${part}`;
}
