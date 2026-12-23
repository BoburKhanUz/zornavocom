import type { OqimFilterGroup, OqimSettings } from '@zornavo/shared';

type T = (key: string, values?: Record<string, string>) => string;

/** Sozlamalar xulosasi (chiplar uchun) — i18n kalitlari orqali. */
export function oqimSummary(s: OqimSettings, t: T): string[] {
  const out: string[] = [];
  if (s.activity) out.push(t(`activity.${s.activity}`));
  for (const m of s.moods) out.push(t(`mood.${m}`));
  for (const l of s.languages) out.push(t(`language.${l}`));
  if (s.familiarity !== 'mixed') out.push(t(`familiarity.${s.familiarity}`));
  return out;
}

export function relaxedText(groups: OqimFilterGroup[], t: T): string {
  return t('relaxed', { groups: groups.map((g) => t(`groups.${g}`)).join(', ') });
}
