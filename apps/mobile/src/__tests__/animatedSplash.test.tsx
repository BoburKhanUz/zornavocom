import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import appConfig from '../../app.config';
import {
  AnimatedSplash,
  FADE_MS,
  INTRO_MS,
  REDUCED_HOLD_MS,
  resetSplashIntroForTests,
  splashIntroPlayed,
  splashLayout,
  TICK_LAND_MS,
} from '@/components/brand/AnimatedSplash';
import { useSettings } from '@/stores/settings';
import { SPLASH_IMAGE_DP, splashMark, splashWordmark } from '@/components/brand/splashGeometry';

let mockReduced = false;
// Reanimated/worklets'ning native qismi testda yo'q — komponentga kerakli API'ning minimal mocki
// (animatsiyalar darhol oxirgi qiymatga o'tadi, callback'lar darhol chaqiriladi).
jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  const sv = (init: unknown) => {
    const box = { value: init };
    return Object.assign(box, { get: () => box.value, set: (v: unknown) => void (box.value = v) });
  };
  const id = (x: unknown) => x;
  return {
    __esModule: true,
    default: { View: RN.View, Image: RN.Image },
    Easing: { linear: id, quad: id, inOut: () => id },
    cancelAnimation: () => undefined,
    runOnJS: (fn: (...a: unknown[]) => unknown) => fn,
    // Har renderda qiymat o'zgargan bo'lsa reaksiya chaqiriladi (soat effektlarda o'zgaradi, keyingi renderda ko'rinadi).
    useAnimatedReaction: (prepare: () => unknown, react: (now: unknown, prev: unknown) => void) => {
      const prevRef = jest.requireActual('react').useRef(null);
      const now = prepare();
      if (now !== prevRef.current) {
        const prev = prevRef.current;
        prevRef.current = now;
        react(now, prev);
      }
    },
    useAnimatedStyle: (fn: () => object) => fn(),
    useReducedMotion: () => mockReduced,
    useSharedValue: (init: unknown) => jest.requireActual('react').useState(() => sv(init))[0],
    withTiming: (to: unknown, _c?: unknown, cb?: (done: boolean) => void) => {
      cb?.(true);
      return to;
    },
  };
});
const mockHide = jest.fn(async () => undefined);
jest.mock('@/lib/kvStorage', () => ({
  kvStorage: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));
jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(async () => undefined),
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));
const mockImpact = Haptics.impactAsync as jest.Mock;
jest.mock('expo-splash-screen', () => ({
  hideAsync: () => mockHide(),
  preventAutoHideAsync: jest.fn(async () => undefined),
}));

beforeEach(() => {
  jest.useFakeTimers();
  mockReduced = false;
  mockHide.mockClear();
  mockImpact.mockClear();
  useSettings.setState({ hapticsEnabled: true });
  resetSplashIntroForTests();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('AnimatedSplash', () => {
  it("native splash bilan bir xil o'lcham: app.config imageWidth = SPLASH_IMAGE_DP", async () => {
    const cfg = appConfig({ config: {} } as never);
    const plugin = cfg.plugins?.find((p) => Array.isArray(p) && p[0] === 'expo-splash-screen') as [
      string,
      { imageWidth: number },
    ];
    expect(plugin[1].imageWidth).toBe(SPLASH_IMAGE_DP);
    // Belgi Android 12+ niqobi (288 dp kanvasda 192 dp doira → radius 96 dp) ichida.
    const [x0, , x1] = splashMark.markBox;
    expect(Math.hypot((x1 - x0) / 2, (x1 - x0) / 2)).toBeLessThan(96);
  });

  it("chiziladi, native splashni yashiradi va intro + so'nishdan keyin onDone chaqiradi", async () => {
    const onDone = jest.fn();
    await render(<AnimatedSplash ready onDone={onDone} />);
    expect(screen.getByTestId('animated-splash')).toBeTruthy();
    expect(screen.getByTestId('animated-splash-wordmark')).toBeTruthy();
    await fireEvent(screen.getByTestId('animated-splash-mark'), 'load');
    expect(mockHide).toHaveBeenCalledTimes(1);
    await act(() => jest.advanceTimersByTime(INTRO_MS - 10));
    expect(onDone).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTime(10 + FADE_MS + 200));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(splashIntroPlayed()).toBe(true);
  });

  it("ilova tayyor bo'lmaguncha oxirgi kadrda kutadi", async () => {
    const onDone = jest.fn();
    const view = await render(<AnimatedSplash ready={false} onDone={onDone} />);
    await act(() => jest.advanceTimersByTime(600)); // rasm onLoad bo'lmasa — zaxira start
    await act(() => jest.advanceTimersByTime(5000));
    expect(mockHide).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    await view.rerender(<AnimatedSplash ready onDone={onDone} />);
    await act(() => jest.advanceTimersByTime(FADE_MS + 200));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("bosish intro'ni o'tkazib yuboradi", async () => {
    const onDone = jest.fn();
    await render(<AnimatedSplash ready onDone={onDone} />);
    await fireEvent(screen.getByTestId('animated-splash'), 'responderRelease');
    await act(() => jest.advanceTimersByTime(FADE_MS + 200));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("harakatni kamaytirish: belgi joyida, qisqa ko'rsatib so'nadi", async () => {
    mockReduced = true;
    const onDone = jest.fn();
    await render(<AnimatedSplash ready onDone={onDone} />);
    await fireEvent(screen.getByTestId('animated-splash-mark'), 'load');
    await act(() => jest.advanceTimersByTime(REDUCED_HOLD_MS - 10));
    expect(onDone).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTime(10 + FADE_MS + 200));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(splashLayout(390, 844, true).markShift).toBe(0);
  });

  describe('ʻ tushish tebranishi', () => {
    it("to'liq harakat: ʻ tushganda aynan bitta light()", async () => {
      await render(<AnimatedSplash ready onDone={jest.fn()} />);
      await fireEvent(screen.getByTestId('animated-splash-mark'), 'load');
      await act(() => jest.advanceTimersByTime(INTRO_MS + FADE_MS + 200));
      expect(mockImpact.mock.calls).toEqual([['light']]);
      // ʻ harflardan keyin, intro tugashidan oldin tushadi.
      expect(TICK_LAND_MS).toBeGreaterThan(450);
      expect(TICK_LAND_MS).toBeLessThan(INTRO_MS);
    });

    it("harakatni kamaytirish: tebranish yo'q", async () => {
      mockReduced = true;
      await render(<AnimatedSplash ready onDone={jest.fn()} />);
      await fireEvent(screen.getByTestId('animated-splash-mark'), 'load');
      await act(() => jest.advanceTimersByTime(REDUCED_HOLD_MS + FADE_MS + 200));
      expect(mockImpact).not.toHaveBeenCalled();
    });

    it("Sozlamalarda vibratsiya o'chiq: tebranish yo'q", async () => {
      useSettings.setState({ hapticsEnabled: false });
      await render(<AnimatedSplash ready onDone={jest.fn()} />);
      await fireEvent(screen.getByTestId('animated-splash-mark'), 'load');
      await act(() => jest.advanceTimersByTime(INTRO_MS + FADE_MS + 200));
      expect(mockImpact).not.toHaveBeenCalled();
    });

    it("bosib o'tkazib yuborilganda: tebranish yo'q", async () => {
      await render(<AnimatedSplash ready onDone={jest.fn()} />);
      await fireEvent(screen.getByTestId('animated-splash'), 'responderRelease');
      await act(() => jest.advanceTimersByTime(INTRO_MS + FADE_MS + 200));
      expect(mockImpact).not.toHaveBeenCalled();
    });
  });

  it('joylashuv: belgi ekran markazida boshlanadi, yozuv eni ≤ 62% va ≤ 340 dp', async () => {
    const L = splashLayout(390, 844);
    expect(L.markLeft + SPLASH_IMAGE_DP / 2).toBe(195);
    expect(L.markTop + SPLASH_IMAGE_DP / 2).toBe(422);
    expect(L.wordWidth).toBeCloseTo(390 * 0.62);
    expect(L.markShift).toBeGreaterThan(0);
    expect(splashLayout(1024, 1366).wordWidth).toBe(splashWordmark.width);
  });
});
