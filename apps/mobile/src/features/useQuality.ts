import { useQuery } from '@tanstack/react-query';
import type { AudioQuality } from '@zornavo/shared';
import { api } from '@/api';
import { useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';
import { effectiveQuality, type SelectableQuality } from './quality';

/** Tarif chegarasi (`/player/entitlements` → `maxQuality`); mehmon yoki yuklanmagan — undefined. */
export function useMaxQuality(): AudioQuality | undefined {
  const authed = useAuth((s) => s.status === 'authed');
  const ent = useQuery({
    queryKey: ['entitlements'],
    queryFn: api.player.entitlements,
    enabled: authed,
    staleTime: 5 * 60_000,
  });
  return authed ? ent.data?.maxQuality : undefined;
}

/** Amaldagi sifat (tanlov ∧ tarif chegarasi) — profil yorlig'i va sifat oynasi shu qiymatni ko'rsatadi. */
export function useEffectiveQuality(): {
  quality: SelectableQuality;
  max: AudioQuality | undefined;
} {
  const pref = useSettings((s) => s.audioQuality);
  const max = useMaxQuality();
  return { quality: effectiveQuality(pref, max), max };
}
