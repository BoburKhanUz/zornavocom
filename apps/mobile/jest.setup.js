// Native modullar testda mavjud emas — mock qilamiz.
jest.mock('react-native-track-player', () => ({
  __esModule: true,
  default: {
    setupPlayer: jest.fn(),
    updateOptions: jest.fn(),
    addEventListener: jest.fn(),
    registerPlaybackService: jest.fn(),
    setQueue: jest.fn(),
    add: jest.fn(),
    remove: jest.fn(),
    removeUpcomingTracks: jest.fn(),
    move: jest.fn(),
    skip: jest.fn(),
    play: jest.fn(),
    pause: jest.fn(),
    seekTo: jest.fn(),
    setRepeatMode: jest.fn(),
    reset: jest.fn(),
    getActiveTrackIndex: jest.fn(async () => 0),
    getActiveTrack: jest.fn(async () => undefined),
    setVolume: jest.fn(async () => undefined),
  },
  Capability: {},
  Event: {},
  State: {},
  TrackType: { Default: 'default', Dash: 'dash', HLS: 'hls', SmoothStreaming: 'smoothstreaming' },
  RepeatMode: { Off: 0, Track: 1, Queue: 2 },
  AppKilledPlaybackBehavior: {},
}));

jest.mock('expo-secure-store', () => {
  const store = new Map();
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
    getItemAsync: jest.fn(async (k) => store.get(k) ?? null),
    setItemAsync: jest.fn(async (k, v) => void store.set(k, v)),
    deleteItemAsync: jest.fn(async (k) => void store.delete(k)),
  };
});
