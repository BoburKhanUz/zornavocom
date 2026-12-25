import {
  BookOpen,
  Car,
  CloudRain,
  Coffee,
  Compass,
  Flame,
  Globe,
  Heart,
  History,
  Moon,
  Music,
  PartyPopper,
  Shuffle,
  Smile,
  Sunrise,
  TrendingUp,
  Waves,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { OqimActivity, OqimFamiliarity, OqimLanguage, OqimMood } from '@zornavo/shared';

/** Oqim sozlamalari ikonkalari (web). Tillar uchun UZ/RU — matnli nishon. */
export const ACTIVITY_ICONS: Record<OqimActivity, LucideIcon> = {
  wake_up: Sunrise,
  commute: Car,
  focus: BookOpen,
  workout: Flame,
  relax: Coffee,
  sleep: Moon,
  celebration: PartyPopper,
};
export const FAMILIARITY_ICONS: Record<OqimFamiliarity, LucideIcon> = {
  familiar: History,
  mixed: Shuffle,
  discover: Compass,
  popular: TrendingUp,
};
export const MOOD_ICONS: Record<OqimMood, LucideIcon> = {
  energetic: Zap,
  happy: Smile,
  calm: Waves,
  sad: CloudRain,
  romantic: Heart,
};
export const LANGUAGE_ICONS: Record<OqimLanguage, LucideIcon | string> = {
  uz: 'UZ',
  ru: 'RU',
  foreign: Globe,
  instrumental: Music,
};
