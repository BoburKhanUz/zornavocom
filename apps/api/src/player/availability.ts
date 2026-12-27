import type { AvailabilityMode } from '@prisma/client';

export interface AvailabilityRule {
  mode: AvailabilityMode;
  territories: string[];
  startsAt: Date | null;
  endsAt: Date | null;
}

/**
 * Hudud cheklovlari (`release_availability`, trek va uning relizlari). Faol qoidalarning HAMMASI bajarilishi kerak:
 * include — mamlakat ro'yxatda; exclude — ro'yxatda emas. Mamlakat noma'lum bo'lsa include qoidasi rad etadi
 * (litsenziya faqat aniq hududlarga), exclude — o'tkazadi.
 */
export function isAvailableIn(
  rules: AvailabilityRule[],
  country: string | null,
  now = new Date(),
): boolean {
  for (const r of rules) {
    if (r.startsAt && r.startsAt > now) continue;
    if (r.endsAt && r.endsAt <= now) continue;
    const list = r.territories.map((t) => t.trim().toUpperCase());
    if (r.mode === 'include' && (!country || !list.includes(country))) return false;
    if (r.mode === 'exclude' && country && list.includes(country)) return false;
  }
  return true;
}
