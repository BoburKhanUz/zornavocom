/**
 * Kampaniya auditoriyasi (`ad_campaigns.targeting` JSON):
 * `{"locales": [...], "cities": [...], "regions": [...], "countries": [...], "platforms": [...], "plans": ["free"],
 *   "genders": [...], "ageMin": 18, "ageMax": 35}`. Bo'sh/berilmagan maydon — cheklov yo'q.
 */
export interface AdAudience {
  locale: string;
  city: string | null;
  region: string | null;
  country: string | null;
  platform: string | null;
  gender: string | null;
  birthDate: Date | null;
}

const list = (v: unknown): string[] | null =>
  Array.isArray(v) && v.length ? v.map((x) => String(x).toLowerCase()) : null;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function ageOf(birthDate: Date | null, now = new Date()): number | null {
  if (!birthDate) return null;
  let age = now.getUTCFullYear() - birthDate.getUTCFullYear();
  const m = now.getUTCMonth() - birthDate.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < birthDate.getUTCDate())) age--;
  return age;
}

/** Noma'lum qiymat (masalan shahar) cheklangan maydonga mos kelmaydi — reklama beruvchi aniq auditoriyaga to'laydi. */
export function matchesTargeting(targeting: unknown, a: AdAudience, now = new Date()): boolean {
  if (!targeting || typeof targeting !== 'object' || Array.isArray(targeting)) return true;
  const t = targeting as Record<string, unknown>;
  const checks: [string[] | null, string | null][] = [
    [list(t.locales), a.locale],
    [list(t.cities), a.city],
    [list(t.regions), a.region],
    [list(t.countries), a.country],
    [list(t.platforms), a.platform],
    [list(t.genders), a.gender],
  ];
  for (const [allowed, value] of checks) {
    if (allowed && (!value || !allowed.includes(value.toLowerCase()))) return false;
  }
  const plans = list(t.plans);
  if (plans && !plans.includes('free')) return false;
  const min = num(t.ageMin);
  const max = num(t.ageMax);
  if (min !== null || max !== null) {
    const age = ageOf(a.birthDate, now);
    if (age === null || (min !== null && age < min) || (max !== null && age > max)) return false;
  }
  return true;
}

/** Ustuvorligi eng yuqori guruhdan og'irlik bo'yicha tasodifiy tanlov. */
export function pickWeighted<T extends { priority: number; weight: number }>(
  items: T[],
  rnd: () => number = Math.random,
): T | null {
  if (!items.length) return null;
  const top = Math.max(...items.map((i) => i.priority));
  const group = items.filter((i) => i.priority === top);
  const total = group.reduce((s, i) => s + Math.max(1, i.weight), 0);
  let r = rnd() * total;
  for (const i of group) {
    r -= Math.max(1, i.weight);
    if (r < 0) return i;
  }
  return group[group.length - 1];
}
