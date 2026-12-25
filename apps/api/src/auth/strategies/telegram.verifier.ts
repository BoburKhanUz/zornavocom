import { createHash, createHmac } from 'node:crypto';
import type { TelegramLogin } from '@zornavo/shared';
import { safeEqual } from '../../common/security/crypto.util';

/** Telegram Login ma'lumoti shuncha soniyadan eski bo'lsa rad etiladi (replay oynasini qisqartirish). */
export const TELEGRAM_MAX_AGE_SEC = 600;

/**
 * Telegram Login Widget ma'lumotini tekshirish (https://core.telegram.org/widgets/login#checking-authorization):
 * data_check_string = hash'dan tashqari barcha maydonlar `key=value`, alifbo tartibida, `\n` bilan;
 * secret_key = SHA256(bot_token); hash = hex(HMAC_SHA256(data_check_string, secret_key)).
 */
export function verifyTelegramLogin(
  data: TelegramLogin & Record<string, unknown>,
  botToken: string,
  nowSec = Math.floor(Date.now() / 1000),
): { ok: true } | { ok: false; reason: 'not_configured' | 'bad_hash' | 'expired' } {
  if (!botToken) return { ok: false, reason: 'not_configured' };
  const { hash, ...rest } = data;
  const checkString = Object.keys(rest)
    .filter((k) => rest[k] !== undefined && rest[k] !== null)
    .sort()
    .map((k) => `${k}=${String(rest[k])}`)
    .join('\n');
  const secret = createHash('sha256').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(checkString).digest('hex');
  if (typeof hash !== 'string' || !safeEqual(expected, hash.toLowerCase()))
    return { ok: false, reason: 'bad_hash' };
  if (
    nowSec - Number(data.auth_date) > TELEGRAM_MAX_AGE_SEC ||
    Number(data.auth_date) > nowSec + 300
  ) {
    return { ok: false, reason: 'expired' };
  }
  return { ok: true };
}
