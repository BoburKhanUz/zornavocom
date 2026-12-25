import type { PresaleClientPlatform } from '@zornavo/shared';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Sotib olish kanali qaysi sozlamadan olinadi: iOS → `presale_channel_ios`, Google Play build → `presale_channel_android_play`,
 * to'g'ridan-to'g'ri APK → `presale_channel_android_apk`. Android tarqatish turi build vaqtida `ANDROID_DISTRIBUTION`
 * (`play` | `apk`, standart `play`) bilan belgilanadi — app.config.ts `extra.androidDistribution`.
 * Do'kon tekshiruvchisini aniqlash mantiqi YO'Q: xatti-harakat faqat sozlama va build turiga bog'liq.
 */
export function presalePlatform(
  os: string = Platform.OS,
  distribution: unknown = (
    Constants.expoConfig?.extra as { androidDistribution?: unknown } | undefined
  )?.androidDistribution,
): PresaleClientPlatform {
  if (os === 'ios') return 'ios';
  if (os === 'android') return distribution === 'apk' ? 'android_apk' : 'android_play';
  return 'web';
}
