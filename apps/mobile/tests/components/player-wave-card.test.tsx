import { fireEvent, render, screen } from '@testing-library/react-native';
import { WaveFromTrackCard } from '@/components/player/WaveFromTrackCard';
import { TRACKS } from '@/api/mock/data';

jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { View: RN.View, createAnimatedComponent: (c: unknown) => c },
    cancelAnimation: () => undefined,
    Easing: { linear: 0 },
    useAnimatedStyle: (fn: () => object) => fn(),
    useReducedMotion: () => true,
    useSharedValue: (value: unknown) => ({ value }),
    withRepeat: (v: unknown) => v,
    withSpring: (v: unknown) => v,
    withTiming: (v: unknown) => v,
  };
});
const mockStart = jest.fn(async (..._a: unknown[]) => undefined);
let mockWave: { engine: string; seed: { type: string; id: string } } | null = null;
let mockEnabled = true;
jest.mock('@/oqim/waveRuntime', () => ({
  startWaveWithToast: (...a: unknown[]) => mockStart(...a),
  useCurrentWave: () => mockWave,
  useWaveAccess: () => ({ enabled: mockEnabled, authed: true, loading: false, canPlay: false }),
}));

const track = TRACKS[0]!;
const card = () => (
  <WaveFromTrackCard
    track={track}
    moving={false}
    onRequireLogin={jest.fn()}
    onRequirePremium={jest.fn()}
  />
);

describe("pleyer: «Shu trekdan to'lqin» tasmasi", () => {
  beforeEach(() => {
    mockStart.mockClear();
    mockWave = null;
    mockEnabled = true;
  });
  it("trek nomini ko'rsatadi va bosilganda shu trekdan to'lqin boshlaydi", async () => {
    await render(card());
    expect(screen.getByText(track.title)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('player-wave-card'));
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockStart.mock.calls[0]![0]).toEqual({ type: 'track', track });
  });
  it("shu trekning to'lqini ijroda bo'lsa qayta boshlamaydi", async () => {
    mockWave = { engine: 'oqim', seed: { type: 'track', id: track.id } };
    await render(card());
    await fireEvent.press(screen.getByTestId('player-wave-card'));
    expect(mockStart).not.toHaveBeenCalled();
  });
  it("to'lqin o'chirilgan bo'lsa ko'rinmaydi", async () => {
    mockEnabled = false;
    await render(card());
    expect(screen.queryByTestId('player-wave-card')).toBeNull();
  });
});
