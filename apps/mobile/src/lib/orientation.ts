import { Dimensions, Platform } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';
import { logger } from '@/lib/logger';
import { shouldLockPortrait, type Size } from './responsive';

type Lock = (portrait: boolean) => Promise<void>;

const nativeLock: Lock = (portrait) =>
  portrait
    ? ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
    : ScreenOrientation.unlockAsync();

export interface OrientationDeps {
  os?: string;
  getScreen?: () => Size;
  subscribe?: (cb: (screen: Size) => void) => () => void;
  lock?: Lock;
}

/**
 * Yo'nalish siyosati (docs/DECISIONS.md, "Mobil: telefon — portret, planshet — aylanadi"): telefon — faqat portret,
 * planshet va ochilgan foldable — erkin aylanadi; klip to'liq ekranda bo'lsa telefon ham aylanadi.
 *
 * Info.plist / manifest barcha yo'nalishlarni e'lon qiladi (`orientation: 'default'`): iPad Split View/Stage Manager buni
 * talab qiladi, Android manifestida esa telefon va planshetni ajratib bo'lmaydi. Shu sabab qulf runtime'da, fizik ekran
 * (`Dimensions.get('screen')`, oyna emas — Split View'da oyna kichrayadi) o'lchamiga qarab qo'yiladi va foldable
 * ochilib-yopilganda qayta hisoblanadi.
 */
export function createOrientationPolicy(deps: OrientationDeps = {}) {
  const os = deps.os ?? Platform.OS;
  const enabled = os === 'ios' || os === 'android';
  const getScreen = deps.getScreen ?? (() => Dimensions.get('screen'));
  const lock = deps.lock ?? nativeLock;
  const subscribe =
    deps.subscribe ??
    ((cb) => {
      const sub = Dimensions.addEventListener('change', ({ screen }: { screen: Size }) =>
        cb(screen),
      );
      return () => sub.remove();
    });
  let screen: Size | null = null;
  let mediaFullscreen = false;
  let current: boolean | null = null;

  const apply = () => {
    if (!enabled || !screen) return;
    const portrait = !mediaFullscreen && shouldLockPortrait(screen);
    if (portrait === current) return;
    current = portrait;
    lock(portrait).catch((e: unknown) => logger.warn('orientation lock failed', e));
  };

  return {
    /** Ildiz maketida bir marta; obunani bekor qiluvchi funksiya qaytaradi. */
    start(): () => void {
      if (!enabled) return () => undefined;
      screen = getScreen();
      apply();
      const off = subscribe((s) => {
        screen = s;
        apply();
      });
      return () => {
        off();
        screen = null;
        current = null;
      };
    },
    /** Klip (expo-video) to'liq ekranga o'tganda telefon ham yonboshlab ko'rishi mumkin; chiqqanda portretga qaytadi. */
    setMediaFullscreen(on: boolean) {
      mediaFullscreen = on;
      apply();
    },
  };
}

export const orientationPolicy = createOrientationPolicy();
