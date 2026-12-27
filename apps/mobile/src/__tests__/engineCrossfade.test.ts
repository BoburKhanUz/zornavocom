/** Native dvigatel crossfade: RNTP hodisalari soxta, `setVolume` chaqiruvlari tekshiriladi (soxta taymerlar). */
type Listener = (e: Record<string, unknown>) => void;

describe('native engine crossfade (RNTP volume ramp)', () => {
  const listeners = new Map<string, Listener>();
  const setVolume = jest.fn(async (_v: number) => undefined);
  let now = 1_000_000;

  beforeEach(() => {
    jest.resetModules();
    listeners.clear();
    setVolume.mockClear();
    jest.useFakeTimers();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.doMock('react-native-track-player', () => ({
      __esModule: true,
      default: {
        setupPlayer: jest.fn(async () => undefined),
        updateOptions: jest.fn(async () => undefined),
        addEventListener: (name: string, l: Listener) => void listeners.set(name, l),
        setVolume,
        seekTo: jest.fn(async () => undefined),
        getActiveTrack: jest.fn(async () => ({ gainDb: null })),
      },
      Capability: {},
      Event: {
        PlaybackState: 'state',
        PlaybackActiveTrackChanged: 'track',
        PlaybackProgressUpdated: 'progress',
        PlaybackQueueEnded: 'ended',
        PlaybackError: 'error',
      },
      State: { Playing: 'playing', Paused: 'paused' },
      RepeatMode: { Off: 0, Track: 1, Queue: 2 },
      AppKilledPlaybackBehavior: {},
    }));
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const lastVolume = () => setVolume.mock.calls[setVolume.mock.calls.length - 1]?.[0];

  it('ramps down at the end of a track and up after an automatic advance', async () => {
    const { createNativeEngine } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@/player/engine.native') as typeof import('@/player/engine.native');
    const engine = createNativeEngine();
    await engine.setup();
    await engine.setCrossfade!(6);
    listeners.get('track')!({ index: 0, track: { duration: 200, gainDb: null } });
    listeners.get('state')!({ state: 'playing' });
    listeners.get('progress')!({ position: 100, duration: 200, buffered: 200 });
    expect(lastVolume()).toBe(1);

    listeners.get('progress')!({ position: 194, duration: 200, buffered: 200 });
    now += 3000; // interpolatsiya: 197 s
    jest.advanceTimersByTime(100);
    expect(lastVolume()).toBeCloseTo(Math.sin(Math.PI / 4), 1);
    now += 2900;
    jest.advanceTimersByTime(100);
    expect(lastVolume()!).toBeLessThan(0.1);

    // Avtomatik o'tish: yangi trek jim boshlanadi va 6 s ichida ko'tariladi.
    listeners.get('track')!({ index: 1, track: { duration: 180, gainDb: null } });
    expect(lastVolume()!).toBeLessThan(0.05);
    now += 3000;
    jest.advanceTimersByTime(100);
    expect(lastVolume()).toBeCloseTo(Math.sin(Math.PI / 4), 1);
    now += 3500;
    jest.advanceTimersByTime(200);
    expect(lastVolume()).toBe(1);
  });

  it('manual skip in the middle of a track does not fade in; crossfade 0 keeps full volume', async () => {
    const { createNativeEngine } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@/player/engine.native') as typeof import('@/player/engine.native');
    const engine = createNativeEngine();
    await engine.setup();
    await engine.setCrossfade!(6);
    listeners.get('track')!({ index: 0, track: { duration: 200 } });
    listeners.get('state')!({ state: 'playing' });
    listeners.get('progress')!({ position: 50, duration: 200, buffered: 200 });
    listeners.get('track')!({ index: 1, track: { duration: 200 } });
    expect(lastVolume()).toBe(1);
    await engine.setCrossfade!(0);
    listeners.get('progress')!({ position: 199, duration: 200, buffered: 200 });
    expect(lastVolume()).toBe(1);
  });

  it('keeps loudness normalisation as the base volume', async () => {
    const { createNativeEngine } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('@/player/engine.native') as typeof import('@/player/engine.native');
    const engine = createNativeEngine();
    await engine.setup();
    await engine.setCrossfade!(4);
    listeners.get('track')!({ index: 0, track: { duration: 100, gainDb: -6 } });
    expect(lastVolume()).toBeCloseTo(10 ** (-6 / 20), 3);
    listeners.get('state')!({ state: 'playing' });
    listeners.get('progress')!({ position: 98, duration: 100, buffered: 100 });
    expect(lastVolume()).toBeCloseTo(10 ** (-6 / 20) * Math.sin(Math.PI / 4), 2);
  });
});
