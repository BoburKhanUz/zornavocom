import { Errors } from '../common/errors/app-exception';

/**
 * play_events qabul oynasi. Klient offline tinglashlarni keyin yuboradi, lekin:
 *  - 14 kundan eski hodisa qabul qilinmaydi (royalti davri yopilishiga ta'sir cheklangan, partitsiya mavjud);
 *  - kelajakdagi vaqt 5 daqiqagacha (soat farqi) ruxsat.
 * Default partitsiya yo'q — oynadan tashqari vaqt DB'da ham INSERT xatosi beradi, shuning uchun bu yerda
 * oldindan 400 bilan rad etiladi.
 */
export const PLAY_MAX_AGE_MS = 14 * 24 * 3600_000;
export const PLAY_MAX_FUTURE_MS = 5 * 60_000;

export function isPlayTimestampAccepted(occurredAt: Date, now: Date = new Date()): boolean {
  const t = occurredAt.getTime();
  if (!Number.isFinite(t)) return false;
  const n = now.getTime();
  return t >= n - PLAY_MAX_AGE_MS && t <= n + PLAY_MAX_FUTURE_MS;
}

export function assertPlayTimestamp(occurredAt: Date, now: Date = new Date()): void {
  if (!isPlayTimestampAccepted(occurredAt, now)) {
    throw Errors.badRequest(
      'PLAY_TIMESTAMP_OUT_OF_RANGE',
      'Tinglash vaqti qabul oynasidan tashqarida (−14 kun … +5 daqiqa)',
    );
  }
}
