import { Dimensions } from 'react-native';

/** Oyna o'lchamini (dp) o'rnatadi: `useWindowDimensions` / `Dimensions.get` shu qiymatni qaytaradi. */
export function setWindow(width: number, height: number, fontScale = 1) {
  const d = { width, height, scale: 2, fontScale };
  Dimensions.set({ window: d, screen: d });
}
