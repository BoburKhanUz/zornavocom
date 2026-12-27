import {
  CONTENT_MAX_WIDTH,
  gridColumns,
  gridTileWidth,
  isTabletScreen,
  scrollToReveal,
  shouldLockPortrait,
} from '@/lib/responsive';
import { createOrientationPolicy } from '@/lib/orientation';
import { scaledLineHeight } from '@/components/ui/Text';
import { layout } from '@/theme';

// Audit qilingan viewport'lar (dp): telefonlar, landshaft, planshetlar.
const PHONES = [
  [320, 568],
  [360, 640],
  [360, 800],
  [375, 667],
  [390, 844],
  [393, 852],
  [412, 915],
  [430, 932],
] as const;
const TABLETS = [
  [768, 1024],
  [744, 1133], // iPad mini 6
  [1024, 1366],
  [800, 1280],
  [1194, 834],
  [673, 841], // ochilgan foldable (Galaxy Z Fold ichki ekran)
] as const;

describe('telefon maydoni', () => {
  const { phoneFieldFit } =
    jest.requireActual<typeof import('@/lib/responsive')>('@/lib/responsive');
  // Kontent kengligi (24 dp chekka, 1.5 dp hoshiya) va o'lchangan matn kengliklari: raqam ~121, "+998" ~46, bayroq + oraliq ~26 dp.
  it.each([
    [320, 1],
    [320, 1.15],
    [320, 1.5],
    [320, 2],
    [360, 1],
    [360, 1.15],
    [360, 1.5],
    [375, 1.2],
    [393, 1],
    [393, 1.5],
    [412, 1.3],
    [430, 2],
  ])('%i dp, shrift x%f: raqam to`liq sig`adi', (width, fontScale) => {
    const f = phoneFieldFit(width, fontScale);
    const k = Math.min(fontScale, f.maxScale);
    const digits = f.tight ? 121 : 138;
    const text = (digits + 46 + (f.showFlag ? 26 : 0)) * k;
    const chrome = f.tight ? 62 : 92;
    expect(text + chrome).toBeLessThanOrEqual(width - 51);
  });
});

describe('responsive: telefon / planshet', () => {
  it.each(PHONES)('%ix%i telefon — portretga qulflanadi (landshaftda ham)', (w, h) => {
    expect(isTabletScreen({ width: w, height: h })).toBe(false);
    expect(shouldLockPortrait({ width: w, height: h })).toBe(true);
    expect(shouldLockPortrait({ width: h, height: w })).toBe(true);
  });

  it.each(TABLETS)('%ix%i planshet — erkin aylanadi', (w, h) => {
    expect(isTabletScreen({ width: w, height: h })).toBe(true);
    expect(shouldLockPortrait({ width: h, height: w })).toBe(false);
  });

  it('panjara ustunlari: telefon 2, kichik planshet 3, katta planshet / landshaft 4', () => {
    expect(PHONES.map(([w]) => gridColumns(w))).toEqual(PHONES.map(() => 2));
    expect(gridColumns(768)).toBe(3);
    expect(gridColumns(800)).toBe(3);
    expect(gridColumns(1024)).toBe(4);
    expect(gridColumns(1194)).toBe(4);
  });

  it('panjara kataklari ekranga sig`adi va juda keng ekranda cho`zilmaydi', () => {
    for (const w of [320, 360, 390, 430, 768, 800, 1024, 1194, 1366]) {
      const cols = gridColumns(w);
      const tile = gridTileWidth(w);
      expect(tile * cols + 12 * (cols - 1) + 32).toBeLessThanOrEqual(Math.min(w, 1000) + 0.01);
      expect(tile).toBeGreaterThan(130); // 320 dp da ham matn sig'adigan katak
      expect(tile).toBeLessThanOrEqual(260);
    }
    expect(CONTENT_MAX_WIDTH).toBe(layout.maxContentWidth);
  });
});

describe('scrollToReveal (klaviatura ochilganda maydonni ko`rsatish)', () => {
  it('maydon ko`rinib turgan bo`lsa — siljitmaydi', () => {
    expect(
      scrollToReveal({ fieldTop: 100, fieldBottom: 152, scrollY: 0, visibleHeight: 300 }),
    ).toBeNull();
  });
  it('maydon klaviatura ostida — pastki chetini ko`rinadigan qismga olib chiqadi', () => {
    // 320x568, klaviatura ochilgan: 295 dp joy, telefon maydoni 330..382
    expect(
      scrollToReveal({ fieldTop: 330, fieldBottom: 382, scrollY: 0, visibleHeight: 295 }),
    ).toBe(382 + 24 - 295);
  });
  it('maydon tepada yashiringan — tepasiga tekislaydi', () => {
    expect(
      scrollToReveal({ fieldTop: 40, fieldBottom: 90, scrollY: 200, visibleHeight: 300 }),
    ).toBe(16);
  });
  it('maydon ko`rinadigan qismdan baland — tepasidan ko`rsatadi, manfiy bo`lmaydi', () => {
    expect(scrollToReveal({ fieldTop: 10, fieldBottom: 600, scrollY: 0, visibleHeight: 300 })).toBe(
      0,
    );
    expect(
      scrollToReveal({ fieldTop: 10, fieldBottom: 20, scrollY: 0, visibleHeight: 0 }),
    ).toBeNull();
  });
});

describe('orientation policy', () => {
  type S = { width: number; height: number };
  const run = (os: string, screen: S) => {
    const lock = jest.fn(async (_portrait: boolean) => undefined);
    let emit: (s: S) => void = () => undefined;
    const off = jest.fn();
    const policy = createOrientationPolicy({
      os,
      getScreen: () => screen,
      subscribe: (cb: (s: S) => void) => {
        emit = cb;
        return off;
      },
      lock,
    });
    const dispose = policy.start();
    return { lock, policy, emit: (s: S) => emit(s), dispose, off };
  };

  it.each(['android', 'ios'])('%s telefon — portret qulfi', (os) => {
    const { lock } = run(os, { width: 412, height: 915 });
    expect(lock.mock.calls).toEqual([[true]]);
  });

  it.each(['android', 'ios'])('%s planshet — qulf yo`q', (os) => {
    const { lock } = run(os, { width: 1024, height: 1366 });
    expect(lock.mock.calls).toEqual([[false]]);
  });

  it('foldable ochilib-yopilganda qayta hisoblanadi, bir xil holatda takrorlanmaydi', () => {
    const { lock, emit, dispose, off } = run('android', { width: 374, height: 841 });
    emit({ width: 374, height: 840 });
    emit({ width: 673, height: 841 });
    emit({ width: 374, height: 841 });
    expect(lock.mock.calls).toEqual([[true], [false], [true]]);
    dispose();
    expect(off).toHaveBeenCalled();
  });

  it('klip to`liq ekranda — telefon vaqtincha aylanadi, chiqqanda portretga qaytadi', () => {
    const { lock, policy } = run('ios', { width: 390, height: 844 });
    policy.setMediaFullscreen(true);
    policy.setMediaFullscreen(false);
    expect(lock.mock.calls).toEqual([[true], [false], [true]]);
  });

  it('web — qulf yo`q', () => {
    const { lock, policy } = run('web', { width: 390, height: 844 });
    policy.setMediaFullscreen(true);
    expect(lock).not.toHaveBeenCalled();
  });
});

describe('katta shrift (fontScale 1.3–2.0): belgilangan balandlikdagi UI kesilmaydi', () => {
  it.each([1, 1.3, 1.5, 2])('fontScale %f: tab bar (56 dp) — ikonka + yorliq sig`adi', (scale) => {
    const label = scaledLineHeight('overline', scale, layout.tabLabelMaxFontScale);
    expect(24 + 3 + label).toBeLessThanOrEqual(layout.tabBarHeight);
  });

  it.each([1, 1.3, 1.5, 2])(
    'fontScale %f: mini pleyer (64 dp) — nom + ijrochi sig`adi',
    (scale) => {
      const h = scaledLineHeight('label', scale) + 2 + scaledLineHeight('caption', scale);
      expect(h).toBeLessThanOrEqual(layout.miniPlayerHeight - 8);
    },
  );

  it('chegara 1 dan kichik shriftni kichraytirmaydi, cap dan oshirmaydi', () => {
    expect(scaledLineHeight('body', 0.85)).toBe(21);
    expect(scaledLineHeight('body', 3)).toBeCloseTo(21 * 1.6);
  });
});

describe('useRevealFocusedInput: kichik telefonda klaviatura fokusdagi maydonni yopmaydi', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { renderHook, act } = require('@testing-library/react-native');
  const { Keyboard, TextInput } = require('react-native');
  const { useRevealFocusedInput } = require('@/lib/useRevealFocusedInput');
  /* eslint-enable @typescript-eslint/no-require-imports */

  it('klaviatura ochilib ScrollView qisqarganda maydon ko`rinadigan joyga suriladi', async () => {
    const handlers: Record<string, () => void> = {};
    const add = jest.spyOn(Keyboard, 'addListener').mockImplementation((...args: unknown[]) => {
      handlers[args[0] as string] = args[1] as () => void;
      return { remove: jest.fn() } as never;
    });
    // 320x568: telefon maydoni kontentda 330..382 dp
    const focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({
      measureLayout: (_inner: unknown, ok: (x: number, y: number, w: number, h: number) => void) =>
        ok(24, 330, 272, 52),
    } as never);
    const scrollTo = jest.fn();
    const { result, unmount } = await renderHook(() => useRevealFocusedInput());
    result.current.scrollRef.current = { getInnerViewRef: () => ({}), scrollTo };
    const layout = (height: number) => ({ nativeEvent: { layout: { height } } }) as never;
    await act(async () => result.current.onLayout(layout(520)));
    expect(scrollTo).not.toHaveBeenCalled(); // klaviatura yopiq
    await act(async () => {
      handlers.keyboardDidShow?.();
      result.current.onLayout(layout(295)); // KeyboardAvoidingView padding'i qo'llandi
    });
    expect(scrollTo).toHaveBeenCalledWith({ y: 382 + 24 - 295, animated: true });
    await act(async () => unmount());
    add.mockRestore();
    focused.mockRestore();
  });
});

describe('textBasis: matn ustuni shrift bilan kattalashadi', () => {
  const { textBasis } = jest.requireActual<typeof import('@/lib/responsive')>('@/lib/responsive');
  it.each([
    [1, 130],
    [0.85, 130],
    [1.5, 195],
    [3, 195],
  ])('shrift %f -> %i dp', (scale, dp) => expect(textBasis(130, scale)).toBe(dp));
});
