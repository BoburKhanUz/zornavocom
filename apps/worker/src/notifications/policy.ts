import type { NotificationChannel, NotificationType } from '@prisma/client';
import { notificationDefaultEnabled } from '@zornavo/shared';
import { z } from 'zod';

/** Tur bo'yicha standart kanallar (foydalanuvchi sozlamasi o'chirmagan bo'lsa). In-app — `notifications` qatorining o'zi. */
export const DEFAULT_CHANNELS: Record<NotificationType, NotificationChannel[]> = {
  new_release: ['in_app', 'push', 'telegram'],
  comment_reply: ['in_app', 'push', 'telegram'],
  comment_like: ['in_app'],
  new_follower: ['in_app', 'push', 'telegram'],
  moderation_result: ['in_app', 'push', 'email', 'telegram'],
  contract_required: ['in_app', 'push', 'email', 'telegram'],
  label_invitation: ['in_app', 'push', 'email', 'telegram'],
  subscription: ['in_app', 'push', 'email', 'telegram'],
  payment: ['in_app', 'push', 'email', 'telegram'],
  payout: ['in_app', 'push', 'email', 'sms', 'telegram'],
  royalty_statement: ['in_app', 'email', 'telegram'],
  artist_weekly: ['in_app', 'push', 'telegram'],
  support: ['in_app', 'push', 'email', 'telegram'],
  system: ['in_app', 'email', 'telegram'],
  marketing: ['in_app', 'push', 'telegram'],
};

/** Tranzaksion turlar: sokin soatlarga bo'ysunmaydi; SMS faqat shular uchun. */
export const TRANSACTIONAL: ReadonlySet<NotificationType> = new Set([
  'payment',
  'subscription',
  'payout',
  'contract_required',
  'system',
]);

/** Marketing email/SMS/Telegram faqat aniq rozilik (preference enabled=true) bilan. */
export function channelAllowed(
  type: NotificationType,
  channel: NotificationChannel,
  pref: boolean | undefined,
): boolean {
  if (channel === 'sms' && !TRANSACTIONAL.has(type)) return false;
  if (type === 'marketing' && (channel === 'email' || channel === 'sms')) return pref === true;
  if (channel === 'telegram') return pref ?? notificationDefaultEnabled(type, channel);
  return pref !== false;
}

export interface QuietHours {
  enabled: boolean;
  start: string;
  end: string;
  timezone: string;
}

/** Foydalanuvchi `preferences.quietHours` (ixtiyoriy) — global sozlamani almashtiradi. */
const userQuietSchema = z.object({
  enabled: z.boolean(),
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  timezone: z.string().min(1).max(64).optional(),
});

export function effectiveQuietHours(global: QuietHours, preferences: unknown): QuietHours {
  const p = (preferences as { quietHours?: unknown } | null)?.quietHours;
  const parsed = userQuietSchema.safeParse(p);
  return parsed.success
    ? { ...global, ...parsed.data, timezone: parsed.data.timezone ?? global.timezone }
    : global;
}

function minutesInZone(date: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const h = Number(parts.find((x) => x.type === 'hour')?.value ?? 0);
    const m = Number(parts.find((x) => x.type === 'minute')?.value ?? 0);
    return h * 60 + m;
  } catch {
    return minutesInZone(date, 'Asia/Tashkent');
  }
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Sokin soatlar ichidami; ichida bo'lsa — oraliq tugashigacha qancha ms. Oraliq yarim tundan o'tishi mumkin
 * (22:00 → 08:00). Natija daqiqa aniqligida.
 */
export function quietDelayMs(q: QuietHours, now: Date): number {
  if (!q.enabled || q.start === q.end) return 0;
  const cur = minutesInZone(now, q.timezone);
  const s = toMin(q.start);
  const e = toMin(q.end);
  const inside = s < e ? cur >= s && cur < e : cur >= s || cur < e;
  if (!inside) return 0;
  const untilEnd = (e - cur + 24 * 60) % (24 * 60);
  return untilEnd * 60_000 - now.getUTCSeconds() * 1000;
}
