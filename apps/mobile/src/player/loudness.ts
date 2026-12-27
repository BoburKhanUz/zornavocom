/**
 * Ovoz balandligini tenglashtirish (EBU R128). API `/tracks/:id/stream` javobida `gainDb` beradi
 * (true peak bilan cheklangan). react-native-track-player'da kuchaytirgich yo'q — `setVolume` 0..1,
 * shuning uchun faqat pasaytiriladi (baland treklar), jim treklar o'z darajasida qoladi.
 */
export function normalizationVolume(gainDb: number | null | undefined, enabled: boolean): number {
  if (!enabled || gainDb == null || !Number.isFinite(gainDb) || gainDb >= 0) return 1;
  return Math.max(0.05, Math.pow(10, Math.max(-24, gainDb) / 20));
}
