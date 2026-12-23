const QUALITY_ORDER = ['low', 'normal', 'high', 'lossless'] as const;
type Q = (typeof QUALITY_ORDER)[number];

/** Tanlangan sifat tarif chegarasidan oshmaydimi (`/player/entitlements` → `maxQuality`). */
export const qualityAllowed = (q: Q, max: Q | undefined) =>
  !max || QUALITY_ORDER.indexOf(q) <= QUALITY_ORDER.indexOf(max);
