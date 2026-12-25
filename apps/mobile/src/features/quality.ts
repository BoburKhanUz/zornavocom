import type { AudioQuality } from '@zornavo/shared';

const QUALITY_ORDER = ['low', 'normal', 'high', 'lossless'] as const;
type Q = (typeof QUALITY_ORDER)[number];

/** Mobil ilovada tanlanadigan sifatlar (lossless — hozircha faqat web/desktop). */
export const SELECTABLE_QUALITIES = ['low', 'normal', 'high'] as const;
export type SelectableQuality = (typeof SELECTABLE_QUALITIES)[number];
/** Foydalanuvchi tanlovi: `auto` — tarif ruxsat bergan eng yuqori sifat (standart). */
export type QualityPreference = SelectableQuality | 'auto';

/** Tanlangan sifat tarif chegarasidan oshmaydimi (`/player/entitlements` → `maxQuality`). */
export const qualityAllowed = (q: Q, max: Q | undefined) =>
  !max || QUALITY_ORDER.indexOf(q) <= QUALITY_ORDER.indexOf(max);

/** Tarif ruxsat bergan eng yuqori tanlanadigan sifat (entitlement hali yo'q — `normal`, bepul tarif standarti). */
export function bestAllowedQuality(max: AudioQuality | undefined): SelectableQuality {
  if (!max) return 'normal';
  for (let i = SELECTABLE_QUALITIES.length - 1; i >= 0; i--) {
    const q = SELECTABLE_QUALITIES[i]!;
    if (qualityAllowed(q, max)) return q;
  }
  return 'low';
}

/**
 * Amaldagi sifat = tanlov, tarif chegarasi bilan cheklangan. `auto` → eng yuqori ruxsat etilgan.
 * Masalan Premium (`maxQuality: high`) + `auto` → `high`; obuna tugasa (`normal`) + tanlov `high` → `normal`.
 */
export function effectiveQuality(
  pref: QualityPreference,
  max: AudioQuality | undefined,
): SelectableQuality {
  const best = bestAllowedQuality(max);
  if (pref === 'auto') return best;
  return qualityAllowed(pref, max) ? pref : best;
}
