import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ArtistSummary } from '@zornavo/shared';
import { ArtistAvatar, artistInitials } from '@/components/player/ArtistAvatar';
import { downloadButtonState, waveCardState } from '@/components/player/extrasState';
import { LyricsButton } from '@/components/player/LyricsButton';
import { ringRotations } from '@/components/player/ProgressRing';
import { i18n } from '@/i18n';
import { downloadFraction } from '@/lib/offline/downloads';

jest.mock('@/lib/offline/index', () => ({ getOfflineStore: () => null }));
jest.mock('@/api', () => ({ api: {}, client: {} }));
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

const artist = (name: string, avatarUrl: string | null = null): ArtistSummary => ({
  id: '00000000-0000-4000-8000-000000000001',
  name,
  slug: 'x',
  avatarUrl,
  verified: true,
});

beforeAll(async () => {
  await i18n.changeLanguage('uz-Latn');
});

describe("to'liq pleyer qo'shimchalari", () => {
  it("artist rasmi: bosh harflar zaxirasi, i18n yorlig'i, bosilganda artistga", async () => {
    expect(artistInitials('Sherali Joʻrayev')).toBe('SJ');
    expect(artistInitials('  konsta ')).toBe('K');
    expect(artistInitials('Ozoda Nur Saidova')).toBe('OS');
    const onPress = jest.fn();
    await render(
      <ArtistAvatar
        artists={[artist('Yulduz Usmonova'), artist('Konsta')]}
        coverUrl={null}
        onPress={onPress}
      />,
    );
    expect(screen.getByTestId('player-artist-initials')).toHaveTextContent('YU');
    const btn = screen.getByLabelText('Sanʼatkor: Yulduz Usmonova');
    await fireEvent.press(btn);
    expect(onPress).toHaveBeenCalledTimes(1);
    // Rasm bor — bosh harflar ko'rsatilmaydi; ijrochi yo'q — hech narsa.
    await render(
      <ArtistAvatar
        artists={[artist('Rayhon', 'https://cdn.example/a.jpg')]}
        coverUrl={null}
        onPress={onPress}
      />,
    );
    expect(screen.queryByTestId('player-artist-initials')).toBeNull();
    expect(
      (await render(<ArtistAvatar artists={[]} coverUrl={null} onPress={onPress} />)).toJSON(),
    ).toBeNull();
  });

  it("qo'shiq matni tugmasi: matn yo'q — o'chiq; bayroq o'chiq — yashirin", async () => {
    const onPress = jest.fn();
    const { rerender } = await render(
      <LyricsButton enabled hasLyrics={false} color="#fff" onPress={onPress} />,
    );
    const off = screen.getByLabelText('Bu trekda qoʻshiq matni yoʻq');
    expect(off).toBeDisabled();
    await fireEvent.press(off);
    expect(onPress).not.toHaveBeenCalled();
    await rerender(<LyricsButton enabled hasLyrics color="#fff" onPress={onPress} />);
    await fireEvent.press(screen.getByLabelText('Qoʻshiq matni'));
    expect(onPress).toHaveBeenCalledTimes(1);
    await rerender(<LyricsButton enabled={false} hasLyrics color="#fff" onPress={onPress} />);
    expect(screen.queryByTestId('player-lyrics')).toBeNull();
  });

  it("yuklab olish holatlari: yashirin / bo'sh / yuklanmoqda / yuklangan / Premium qulfi", () => {
    const base = {
      supported: true,
      authed: true,
      flagOn: true,
      downloaded: false,
      busy: false,
      allowed: true,
    };
    expect(downloadButtonState(base)).toBe('idle');
    expect(downloadButtonState({ ...base, busy: true })).toBe('downloading');
    expect(downloadButtonState({ ...base, downloaded: true })).toBe('downloaded');
    expect(downloadButtonState({ ...base, allowed: false })).toBe('locked');
    expect(downloadButtonState({ ...base, allowed: undefined })).toBe('idle');
    // Web preview (ombor yo'q), mehmon, bayroq o'chiq — yangi yuklash yo'q; yuklangani esa doim ko'rinadi.
    expect(downloadButtonState({ ...base, supported: false })).toBe('hidden');
    expect(downloadButtonState({ ...base, authed: false })).toBe('hidden');
    expect(downloadButtonState({ ...base, flagOn: false })).toBe('hidden');
    expect(downloadButtonState({ ...base, flagOn: false, downloaded: true })).toBe('downloaded');
  });

  it('progress: bosqich → ulush, halqa burchaklari', () => {
    expect(downloadFraction({ phase: 'licensing' })).toBeLessThan(
      downloadFraction({ phase: 'segments', done: 0, total: 4 }),
    );
    expect(downloadFraction({ phase: 'segments', done: 2, total: 4 })).toBeCloseTo(0.51);
    expect(downloadFraction({ phase: 'done' })).toBe(1);
    expect(downloadFraction({ phase: 'failed' })).toBe(0);
    expect(ringRotations(0)).toEqual({ right: -135, left: 45 });
    expect(ringRotations(0.5)).toEqual({ right: 45, left: 45 });
    expect(ringRotations(1)).toEqual({ right: 45, left: 225 });
    expect(ringRotations(0.25)).toEqual({ right: -45, left: 45 });
    expect(ringRotations(Number.NaN)).toEqual(ringRotations(0));
  });

  it('"Shu trekdan to\'lqin" kartasi holatlari', () => {
    const base = { flagOn: true, starting: false, activeForTrack: false };
    expect(waveCardState(base)).toBe('idle');
    expect(waveCardState({ ...base, starting: true })).toBe('starting');
    expect(waveCardState({ ...base, activeForTrack: true, starting: true })).toBe('active');
    expect(waveCardState({ ...base, flagOn: false })).toBe('hidden');
  });

  it('i18n: yangi kalitlar 4 tilda', () => {
    for (const lng of ['uz-Latn', 'uz-Cyrl', 'ru', 'en']) {
      for (const k of [
        'artistAvatar',
        'noLyricsShort',
        'download',
        'downloading',
        'downloaded',
        'downloadPremium',
      ])
        expect(i18n.exists(`player.${k}`, { lng })).toBe(true);
    }
  });
});
