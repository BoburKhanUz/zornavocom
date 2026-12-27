import type { OqimActivity, OqimFamiliarity, OqimLanguage, OqimMood } from '@zornavo/shared';
import type { IconName } from '@/components/ui/Icon';

/** Oqim sozlamalari ikonkalari (Ionicons). Tillar uchun UZ/RU — matnli nishon. */
export const ACTIVITY_ICONS: Record<OqimActivity, IconName> = {
  wake_up: 'sunny-outline',
  commute: 'car-outline',
  focus: 'book-outline',
  workout: 'flame-outline',
  relax: 'cafe-outline',
  sleep: 'moon-outline',
  celebration: 'sparkles-outline',
};
export const FAMILIARITY_ICONS: Record<OqimFamiliarity, IconName> = {
  familiar: 'time-outline',
  mixed: 'shuffle-outline',
  discover: 'compass-outline',
  popular: 'trending-up-outline',
};
export const MOOD_ICONS: Record<OqimMood, IconName> = {
  energetic: 'flash-outline',
  happy: 'happy-outline',
  calm: 'water-outline',
  sad: 'rainy-outline',
  romantic: 'heart-outline',
};
export const LANGUAGE_ICONS: Record<OqimLanguage, IconName | { text: string }> = {
  uz: { text: 'UZ' },
  ru: { text: 'RU' },
  foreign: 'globe-outline',
  instrumental: 'musical-notes-outline',
};
