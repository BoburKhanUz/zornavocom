/**
 * `ZornavoRingtone` (faqat Android) uchun JS o'rami. Expo Go, iOS, web va jest'da `nativeRingtone === null`.
 */
import { requireOptionalNativeModule } from 'expo';

export type RingtoneKind = 'ringtone' | 'notification' | 'alarm';
export const RINGTONE_KINDS: readonly RingtoneKind[] = ['ringtone', 'notification', 'alarm'];

export interface NativeRingtoneModule {
  canWriteSettings(): boolean;
  openWriteSettings(): void;
  /** Faylni tizim rington ro'yxatiga yozadi (MediaStore). Qaytaradi: `content://` URI. */
  saveToMediaStore(
    fileUri: string,
    title: string,
    mimeType: string,
    kind: RingtoneKind,
  ): Promise<string>;
  /** Standart rington/bildirishnoma/budilnik qilib o'rnatadi (WRITE_SETTINGS kerak). */
  setDefault(contentUri: string, kind: RingtoneKind): Promise<boolean>;
}

export const nativeRingtone: NativeRingtoneModule | null =
  requireOptionalNativeModule<NativeRingtoneModule>('ZornavoRingtone');
