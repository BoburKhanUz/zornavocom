import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { Lyrics } from '@/api/types';
import { LyricsView } from '@/components/player/LyricsView';
import { i18n } from '@/i18n';

jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { View: RN.View, createAnimatedComponent: (c: unknown) => c },
    useAnimatedStyle: (fn: () => object) => fn(),
    useReducedMotion: () => true,
    useSharedValue: (init: unknown) => ({ value: init }),
    withSpring: (v: unknown) => v,
    withTiming: (v: unknown) => v,
  };
});

const lyrics: Lyrics = {
  synced: true,
  plain: null,
  lines: [
    { timeMs: 0, text: 'Birinchi' },
    { timeMs: 4000, text: 'Ikkinchi' },
    { timeMs: 8000, text: 'Uchinchi' },
  ],
};

beforeAll(async () => {
  await i18n.changeLanguage('uz-Latn');
});

/**
 * Ixcham ko'rinish tugma ichida turishi mumkin. Ichidagi qatorlar ham tugma bo'lsa RN web'da
 * `<button>` ichida `<button>` paydo bo'ladi (React: "<button> cannot contain a nested <button>").
 */
describe("LyricsView: tugma ichida tugma yo'q", () => {
  it("onSeek berilmasa qatorlar interaktiv emas (button roli yo'q)", async () => {
    await render(<LyricsView lyrics={lyrics} positionSec={5} compact active />);
    expect(screen.getByText('Ikkinchi')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it("onSeek berilsa qator bosilganda o'sha joyga o'tadi", async () => {
    const onSeek = jest.fn();
    await render(<LyricsView lyrics={lyrics} positionSec={0} active onSeek={onSeek} />);
    expect(screen.getAllByRole('button')).toHaveLength(3);
    await fireEvent.press(screen.getByText('Uchinchi'));
    expect(onSeek).toHaveBeenCalledWith(8);
  });

  it("to'liq pleyer bitta ekran: matn kartasi yo'q, matn alohida tugma orqali ochiladi", () => {
    const src = readFileSync(
      join(__dirname, '..', 'components', 'player', 'FullPlayer.tsx'),
      'utf8',
    );
    expect(src).not.toMatch(/<LyricsView\b/);
    expect(src).toMatch(/<LyricsButton\b/);
  });
});
