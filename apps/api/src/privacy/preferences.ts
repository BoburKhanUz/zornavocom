import type { UserPreferences } from '@zornavo/shared';
import { AUDIO_QUALITY_PREFERENCES } from '@zornavo/shared';

/**
 * `users.preferences` JSON tuzilmasi (migratsiyasiz):
 * `{ audioQuality, privateSession: { startedAt, expiresAt } | null, privateIntervals: [{ from, to }], showSupporterBadges,
 * personalizedRecommendations }`.
 * Shaxsiy seans oraliqlari (oxirgi 50 tasi) "yaqinda tinglangan"dan chiqarib tashlanadi.
 */
export interface StoredPreferences {
  audioQuality?: string;
  privateSession?: { startedAt: string; expiresAt: string } | null;
  privateIntervals?: { from: string; to: string }[];
  /** false — erta tinglash nishonlari ommaviy profilda yashirin (yo'q/true — ko'rinadi). */
  showSupporterBadges?: boolean;
  /** false — shaxsiy tavsiyalar o'chirilgan (yo'q/true — yoqiq). */
  personalizedRecommendations?: boolean;
  [k: string]: unknown;
}

export const MAX_PRIVATE_INTERVALS = 50;

export function asStored(json: unknown): StoredPreferences {
  return json && typeof json === 'object' && !Array.isArray(json)
    ? (json as StoredPreferences)
    : {};
}

export function publicPreferences(json: unknown, now = new Date()): UserPreferences {
  const p = asStored(json);
  const q = (AUDIO_QUALITY_PREFERENCES as readonly string[]).includes(p.audioQuality ?? '')
    ? (p.audioQuality as UserPreferences['audioQuality'])
    : 'auto';
  const active = Boolean(p.privateSession && new Date(p.privateSession.expiresAt) > now);
  return {
    audioQuality: q,
    privateSession: active,
    privateSessionExpiresAt: active ? p.privateSession!.expiresAt : null,
    showSupporterBadges: supporterBadgesVisible(p),
    personalizedRecommendations: recommendationsPersonalized(p),
  };
}

/** Qo'llab-quvvatlovchi nishonlari ommaviy ko'rinadimi (standart — ha; faqat aniq `false` yashiradi). */
export function supporterBadgesVisible(json: unknown): boolean {
  return asStored(json).showSupporterBadges !== false;
}

/** Shaxsiy tavsiyalar yoqiqmi (standart — ha; faqat aniq `false` o'chiradi). */
export function recommendationsPersonalized(json: unknown): boolean {
  return asStored(json).personalizedRecommendations !== false;
}

/** Tarixdan yashiriladigan oraliqlar (faol seans — tugash vaqtigacha: klient soati biroz oldinda bo'lsa ham yashiriladi). */
export function privateIntervals(json: unknown): { from: Date; to: Date }[] {
  const p = asStored(json);
  const out = (p.privateIntervals ?? []).map((i) => ({
    from: new Date(i.from),
    to: new Date(i.to),
  }));
  if (p.privateSession) {
    out.push({
      from: new Date(p.privateSession.startedAt),
      to: new Date(p.privateSession.expiresAt),
    });
  }
  return out.filter(
    (i) => Number.isFinite(i.from.getTime()) && Number.isFinite(i.to.getTime()) && i.to > i.from,
  );
}

/** Shaxsiy seansni yoqish/o'chirish. O'chirilganda (yoki muddati o'tganda) oraliq tarixga yoziladi. */
export function applyPrivateSession(
  json: unknown,
  enabled: boolean,
  hours: number,
  now = new Date(),
): StoredPreferences {
  const p = { ...asStored(json) };
  const intervals = [...(p.privateIntervals ?? [])];
  const current = p.privateSession;
  if (current) {
    const exp = new Date(current.expiresAt);
    intervals.push({ from: current.startedAt, to: (exp < now ? exp : now).toISOString() });
    p.privateSession = null;
  }
  if (enabled)
    p.privateSession = {
      startedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + hours * 3600_000).toISOString(),
    };
  p.privateIntervals = intervals.slice(-MAX_PRIVATE_INTERVALS);
  return p;
}
