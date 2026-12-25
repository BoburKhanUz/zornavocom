import { STREAM_KEY_TOKEN_HEADER } from '@zornavo/shared';

/**
 * Shifrlangan HLS kalit tokenlari (docs/PRESALE.md "Kontent himoyasi") — FAQAT xotirada (diskka/SecureStore'ga
 * yozilmaydi, ilova yopilsa yo'qoladi). Native pleyer (AVPlayer/ExoPlayer) `GET /media/keys/:id` so'roviga bearer
 * qo'sha olmaydi; API qurilmaga bog'langan kalit tokenini (`x-zn-key-token` + `X-Device-Id`) autentifikatsiya sifatida
 * qabul qiladi. Token qisqa muddatli (standart 5 daqiqa): kalit odatda ijro boshida bir marta olinadi; muddati o'tib
 * xato bo'lsa pleyer `recover` orqali oqimni qayta so'raydi va yangi token keladi.
 */
interface Entry {
  token: string;
  expiresAt: number;
  deviceId: string | null;
}

const tokens = new Map<string, Entry>();
const MAX = 64;

/** `GET /tracks/:id/stream` javobidagi `keyToken` ni eslab qoladi (yo'q bo'lsa eskisini o'chiradi). */
export function rememberKeyToken(
  trackId: string,
  keyToken: { token: string; expiresAt: string } | null | undefined,
  deviceId: string | null,
): void {
  tokens.delete(trackId);
  if (!keyToken) return;
  const exp = Date.parse(keyToken.expiresAt);
  tokens.set(trackId, {
    token: keyToken.token,
    expiresAt: Number.isFinite(exp) ? exp : 0,
    deviceId,
  });
  while (tokens.size > MAX) tokens.delete(tokens.keys().next().value!);
}

/** Navbat kaliti (`<trackId>:<seq>`) yoki trek ID'si bo'yicha native pleyer sarlavhalari; token yo'q/eskirgan — undefined. */
export function keyHeadersFor(
  idOrQueueKey: string,
  now = Date.now(),
): Record<string, string> | undefined {
  const trackId = idOrQueueKey.split(':')[0] ?? idOrQueueKey;
  const e = tokens.get(trackId);
  if (!e) return undefined;
  if (e.expiresAt <= now) {
    tokens.delete(trackId);
    return undefined;
  }
  return {
    [STREAM_KEY_TOKEN_HEADER]: e.token,
    ...(e.deviceId ? { 'X-Device-Id': e.deviceId } : {}),
  };
}

export function clearKeyTokens(): void {
  tokens.clear();
}
