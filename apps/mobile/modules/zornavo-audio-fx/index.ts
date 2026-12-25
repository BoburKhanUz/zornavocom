/**
 * `ZornavoAudioFx` (faqat Android) uchun JS o'rami. iOS / Expo Go / web / jest'da `nativeAudioFx === null` —
 * ekvalayzer "bu qurilmada mavjud emas" deb ko'rsatiladi (react-native-track-player iOS'da AVPlayer ishlatadi,
 * AVAudioEngine/AVAudioUnitEQ zanjiriga ulab bo'lmaydi).
 */
import { requireOptionalNativeModule } from 'expo';

export interface EqualizerInfo {
  bands: number;
  centersHz: number[];
  minLevelMb: number;
  maxLevelMb: number;
}

export interface NativeAudioFxModule {
  /** RNTP ExoPlayer audio sessiyasi (topilmasa 0). */
  getPlayerAudioSessionId(): number;
  getEqualizerInfo(sessionId: number): EqualizerInfo;
  setEqualizer(sessionId: number, enabled: boolean, levelsMb: number[]): boolean;
  release(): void;
}

export const nativeAudioFx: NativeAudioFxModule | null =
  requireOptionalNativeModule<NativeAudioFxModule>('ZornavoAudioFx');
