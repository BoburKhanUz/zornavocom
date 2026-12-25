/**
 * "Rington qilib o'rnatish" oqimi (sof mantiq, testlanadi). UI: `components/media/RingtoneSheet.tsx`.
 *
 * Android (native `ZornavoRingtone`):
 *   fayl (mp3/ogg) → keshga yuklash → [Android ≤ 9: WRITE_EXTERNAL_STORAGE so'rovi] → MediaStore (Ringtones/…/Zornavo)
 *   → `WRITE_SETTINGS` bormi? yo'q bo'lsa — tushuntirish dialogi → tizim sozlamasi (`ACTION_MANAGE_WRITE_SETTINGS`)
 *   → ilova oldinga qaytguncha kutish → qayta tekshirish → `RingtoneManager` bilan standart qilib o'rnatish.
 *   Ruxsat berilmasa ham fayl tizim ro'yxatida qoladi (`saved`) — foydalanuvchi uni Sozlamalardan tanlay oladi.
 * iOS: ilovalar rington o'rnata olmaydi — `ios_instructions` (GarageBand yo'riqnomasi + m4r ulashish oynasi).
 * Native modul yo'q (Expo Go) — `unavailable` (oddiy yuklab olish va yo'riqnoma qoladi).
 */
import type { RingtoneFormat } from '@zornavo/shared';
import type { NativeRingtoneModule, RingtoneKind } from '../../modules/zornavo-ringtone';

export type RingtoneSetResult = 'applied' | 'saved' | 'ios_instructions' | 'unavailable';

export class RingtoneSetError extends Error {
  constructor(
    public readonly code: 'STORAGE_DENIED' | 'SAVE_FAILED' | 'APPLY_FAILED' | 'FORMAT_UNSUPPORTED',
  ) {
    super(code);
    this.name = 'RingtoneSetError';
  }
}

export interface RingtoneSetterDeps {
  platform: string;
  /** Android API darajasi (`Platform.Version`). */
  androidApi: number;
  native: NativeRingtoneModule | null;
  /** Ringtonni keshga yuklaydi, `file://` URI qaytaradi. */
  download(url: string, fileName: string): Promise<string>;
  /** Android ≤ 9: `PermissionsAndroid.request(WRITE_EXTERNAL_STORAGE)`. */
  requestStoragePermission(): Promise<boolean>;
  /** "Tizim sozlamalarini o'zgartirish" ruxsati nima uchunligini tushuntiradi; true — sozlamani ochish. */
  confirmOpenSettings(): Promise<boolean>;
  /** Ilova yana oldinga chiqquncha kutadi (sozlamadan qaytish). */
  waitForForeground(): Promise<void>;
}

/** Android uchun MIME (m4r Android'da ishlamaydi — mp3/ogg). */
export function ringtoneMime(format: RingtoneFormat): string | null {
  if (format === 'mp3') return 'audio/mpeg';
  if (format === 'ogg') return 'audio/ogg';
  return null;
}

/** Android'da "o'rnatish" uchun format: tanlangan mp3/ogg, aks holda mavjud bo'lgani (mp3 afzal). */
export function androidSetFormat(
  selected: RingtoneFormat,
  available: readonly RingtoneFormat[],
): RingtoneFormat | null {
  if (selected !== 'm4r' && available.includes(selected)) return selected;
  if (available.includes('mp3')) return 'mp3';
  if (available.includes('ogg')) return 'ogg';
  return null;
}

export function createRingtoneSetter(deps: RingtoneSetterDeps) {
  const canSet = () => deps.platform === 'android' && deps.native !== null;
  return {
    /** UI uchun: "o'rnatish" tugmasi native o'rnatishmi (Android) yoki yo'riqnoma (iOS). */
    mode(): 'native' | 'ios_instructions' | 'unavailable' {
      if (deps.platform === 'ios') return 'ios_instructions';
      return canSet() ? 'native' : 'unavailable';
    },
    async set(input: {
      url: string;
      fileName: string;
      title: string;
      format: RingtoneFormat;
      kind: RingtoneKind;
    }): Promise<RingtoneSetResult> {
      if (deps.platform === 'ios') return 'ios_instructions';
      const native = deps.native;
      if (deps.platform !== 'android' || !native) return 'unavailable';
      const mime = ringtoneMime(input.format);
      if (!mime) throw new RingtoneSetError('FORMAT_UNSUPPORTED');
      const fileUri = await deps.download(input.url, input.fileName);
      if (deps.androidApi < 29 && !(await deps.requestStoragePermission()))
        throw new RingtoneSetError('STORAGE_DENIED');
      let contentUri: string;
      try {
        contentUri = await native.saveToMediaStore(fileUri, input.title, mime, input.kind);
      } catch (e) {
        if ((e as { code?: string })?.code === 'ERR_STORAGE_PERMISSION')
          throw new RingtoneSetError('STORAGE_DENIED');
        throw new RingtoneSetError('SAVE_FAILED');
      }
      if (!native.canWriteSettings()) {
        if (!(await deps.confirmOpenSettings())) return 'saved';
        native.openWriteSettings();
        await deps.waitForForeground();
        if (!native.canWriteSettings()) return 'saved';
      }
      try {
        await native.setDefault(contentUri, input.kind);
      } catch {
        throw new RingtoneSetError('APPLY_FAILED');
      }
      return 'applied';
    },
  };
}

/** AppState asosida: keyingi `active` holatini kutadi (eng ko'pi `timeoutMs`). */
export function waitForActive(
  appState: { addEventListener(t: 'change', l: (s: string) => void): { remove(): void } },
  timeoutMs = 5 * 60_000,
): Promise<void> {
  return new Promise((resolve) => {
    let left = false;
    const done = () => {
      sub.remove();
      clearTimeout(timer);
      resolve();
    };
    const sub = appState.addEventListener('change', (s) => {
      if (s !== 'active') left = true;
      else if (left) done();
    });
    const timer = setTimeout(done, timeoutMs);
  });
}
