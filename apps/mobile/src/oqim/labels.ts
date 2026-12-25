import type { OqimFilterGroup, OqimSettings } from '@zornavo/shared';
import type { OqimT } from './i18n';

/** Sozlamalar xulosasi (chiplar) — web bilan bir xil tartib. */
export function oqimSummary(s: OqimSettings, t: OqimT): string[] {
  const out: string[] = [];
  if (s.activity) out.push(t(`activity.${s.activity}`));
  for (const m of s.moods) out.push(t(`mood.${m}`));
  for (const l of s.languages) out.push(t(`language.${l}`));
  if (s.familiarity !== 'mixed') out.push(t(`familiarity.${s.familiarity}`));
  return out;
}
export const relaxedText = (groups: OqimFilterGroup[], t: OqimT) =>
  t('relaxed', { groups: groups.map((g) => t(`groups.${g}`)).join(', ') });
