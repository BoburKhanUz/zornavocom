import type { PartnerApplicationSummary } from '@zornavo/shared';

export interface NormalizedApplicationSummary {
  name: string | null;
  genres: string[];
  links: string[];
  city: string | null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * `partner_applications.summary` ikki shaklda yoziladi:
 *  - umumiy `partnerApplicationSummarySchema`: `{ displayName, genres, links, city }`;
 *  - studio arizasi (`studio-applications.service`): artist — `{ stageName, city, socials: { instagram, ... } }`,
 *    leybl — `{ companyName, website, contactName }`.
 * Admin ro'yxati va tasdiqlash (artist/leybl nomi) shu yagona ko'rinishdan foydalanadi — aks holda studio
 * arizasi nomsiz ("—") ko'rinadi va tasdiqlanganda artist "Yangi hamkor" nomi bilan yaratiladi.
 */
export function normalizeApplicationSummary(raw: unknown): NormalizedApplicationSummary {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<PartnerApplicationSummary> &
    Record<string, unknown>;
  const socials =
    s.socials && typeof s.socials === 'object'
      ? Object.values(s.socials as Record<string, unknown>)
      : [];
  const links = [...(Array.isArray(s.links) ? s.links : []), ...socials, s.website]
    .map(str)
    .filter((x): x is string => !!x);
  return {
    name: str(s.displayName) ?? str(s.stageName) ?? str(s.companyName),
    genres: Array.isArray(s.genres)
      ? s.genres.filter((g): g is string => typeof g === 'string')
      : [],
    links: [...new Set(links)],
    city: str(s.city),
  };
}
