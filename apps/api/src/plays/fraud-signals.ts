/**
 * Tinglash firibgarligi signallari (sof funksiyalar — unit test). Hodisa yoziladi, lekin `counted=false`,
 * `fraudFlagged=true` va `fraud_flags` qatori yaratiladi (royalti hisobidan chiqadi, moderator ko'rib chiqadi).
 *
 * Qoidalar (versiya `FRAUD_RULES_VERSION` — royalti run `configSnapshot.fraudRulesVersion` ga yoziladi):
 *  - `bot_ua`        — User-Agent bot/skript (curl, python-requests, headless ...).
 *  - `device_blocked`— qurilma bloklangan.
 *  - `duration_exceeds_track` — tinglangan vaqt trek davomiyligidan 1.5 baravar + 5 s dan ko'p (bitta hodisa = bitta ijro).
 *  - `rapid_repeat`  — bitta foydalanuvchi bitta trekni 1 soat ichida `play_fraud_max_repeats_per_hour` dan ko'p
 *                      hisoblangan tinglagan (oshgan qismi hisoblanmaydi).
 *  - `overlap`       — bir foydalanuvchining hisoblangan tinglashlari vaqt bo'yicha jismonan mumkin bo'lmagan darajada
 *                      ustma-ust (bir vaqtda bir nechta trek).
 */
export const FRAUD_RULES_VERSION = 1;

export type FraudRule =
  'bot_ua' | 'device_blocked' | 'duration_exceeds_track' | 'rapid_repeat' | 'overlap';

const BOT_UA =
  /(bot|crawler|spider|curl\/|wget|python-requests|python-urllib|httpclient|okhttp\/[0-2]\.|headless|phantomjs|selenium|puppeteer|playwright)/i;

export function isBotUserAgent(ua: string | null | undefined): boolean {
  return Boolean(ua && BOT_UA.test(ua));
}

export function exceedsTrackDuration(listenedMs: number, trackDurationMs: number): boolean {
  return trackDurationMs > 0 && listenedMs > trackDurationMs * 1.5 + 5_000;
}

export interface PlayWindow {
  start: number;
  end: number;
}

/**
 * Ustma-ust tinglash: yangi hodisa oynasi mavjud hisoblangan oynalar bilan 50% dan ko'p kesishsa — shubhali.
 * (Crossfade/gapless bir necha soniya kesishadi — shuning uchun foiz chegarasi.)
 */
export function overlapsTooMuch(w: PlayWindow, others: PlayWindow[]): boolean {
  const len = Math.max(1, w.end - w.start);
  let overlap = 0;
  for (const o of others) {
    const s = Math.max(w.start, o.start);
    const e = Math.min(w.end, o.end);
    if (e > s) overlap += e - s;
  }
  return overlap / len > 0.5 && overlap > 30_000;
}
