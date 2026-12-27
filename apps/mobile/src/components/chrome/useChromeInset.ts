import { useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePlayer } from '@/player';
import { layout } from '@/theme';

export function useChromeVisible(): boolean {
  const segments = useSegments() as string[];
  return segments[0] !== '(auth)';
}

/** Kontent pastida qoldiriladigan joy: tab bar + mini pleyer + xavfsiz hudud. */
export function useChromeInset(): number {
  const insets = useSafeAreaInsets();
  const visible = useChromeVisible();
  const hasTrack = usePlayer((s) => s.index >= 0);
  if (!visible) return insets.bottom;
  return insets.bottom + layout.tabBarHeight + (hasTrack ? layout.miniPlayerHeight + 8 : 0);
}
