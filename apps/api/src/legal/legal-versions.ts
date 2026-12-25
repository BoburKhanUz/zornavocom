/**
 * Versiya tanlash (sof funksiyalar). Chop etilgan versiya kuchga `effectiveAt` da kiradi (yo'q bo'lsa — `publishedAt`).
 * - joriy (current) — kuchga kirgan versiyalar ichida eng katta raqamli;
 * - kutilayotgan (upcoming) — e'lon qilingan (status=published), lekin hali kuchga kirmagan eng katta raqamli.
 * Eski versiya yangisi kuchga kirgunicha `published` holatida qoladi (13²-modda: 30 kunlik ogohlantirish davri).
 */
export interface VersionLike {
  id: string;
  version: number;
  status: 'draft' | 'published' | 'retired';
  publishedAt: Date | null;
  effectiveAt: Date | null;
}

export const effectiveOf = (v: VersionLike): Date | null => v.effectiveAt ?? v.publishedAt;

export function pickVersions<T extends VersionLike>(
  versions: readonly T[],
  now = new Date(),
): { current: T | null; upcoming: T | null } {
  let current: T | null = null;
  let upcoming: T | null = null;
  for (const v of versions) {
    if (v.status === 'draft' || !v.publishedAt) continue;
    const eff = effectiveOf(v)!;
    if (eff.getTime() <= now.getTime()) {
      // retired versiya ham tarixda kuchda bo'lgan; lekin undan kattaroq kuchdagi versiya bo'lsa o'sha ustun.
      if (v.status === 'published' && (!current || v.version > current.version)) current = v;
    } else if (v.status === 'published' && (!upcoming || v.version > upcoming.version))
      upcoming = v;
  }
  return { current, upcoming };
}

/**
 * Yangi versiya chop etilganda qaysi `published` versiyalar `retired` bo'ladi: yangi versiya darhol kuchga kirsa —
 * qolgan barchasi; kelajakda kirsa — hozir kuchda bo'lgani qoladi (yangisi kuchga kirgunicha), kutilayotgan
 * boshqa versiyalar (almashtirildi) retired.
 */
export function versionsToRetire<T extends VersionLike>(
  versions: readonly T[],
  newVersionId: string,
  newEffectiveAt: Date,
  now = new Date(),
): string[] {
  const others = versions.filter((v) => v.id !== newVersionId && v.status === 'published');
  if (newEffectiveAt.getTime() <= now.getTime()) return others.map((v) => v.id);
  const { current } = pickVersions(others, now);
  return others.filter((v) => v.id !== current?.id).map((v) => v.id);
}
