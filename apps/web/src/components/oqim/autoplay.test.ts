import type { TrackSummary } from '@zornavo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import type { AudioEngineLike, EngineEvents } from '@/lib/audio/engine';
import { createPlayerStore, type PlayerStore } from '@/stores/player';

const track = (n: number): TrackSummary => ({
  id: `t${n}`,
  title: `T${n}`,
  durationSec: 200,
  explicit: n === 9,
  coverUrl: null,
  artists: [],
  album: { id: 'a1', title: 'Albom nomi' } as TrackSummary['album'],
  playCount: 0,
});
let store: StoreApi<PlayerStore>;
const oqim = { start: vi.fn() };
const social = { startRadio: vi.fn() };
vi.mock('@/lib/api', () => ({ api: { oqim, social } }));
vi.mock('@/stores/player-instance', () => ({
  getPlayerStore: () => store,
  usePlayer: () => undefined,
}));
vi.mock('./wave', () => ({ useWaveAccess: () => ({}) }));

const { createAutoplay } = await import('./autoplay');
const { useSettings } = await import('@/stores/settings');
const { useOqim, isOqimPlaying } = await import('./oqim-store');

let events: EngineEvents;
let failSkip = false;
const album = [1, 2, 3].map(track);
const settle = () => new Promise((r) => setTimeout(r, 0));
function setup(access = { authed: true, canPlay: true, canTune: true }) {
  const engine: AudioEngineLike = {
    load: async () => events.onPlaying(true),
    play: async () => events.onPlaying(true),
    pause: () => events.onPlaying(false),
    seek: () => undefined,
    setVolume: () => undefined,
    stop: () => undefined,
    setListeners: (e) => (events = e),
  };
  store = createPlayerStore({
    engine,
    resolveStream: async (t, o) => {
      if (o?.skip && failSkip) throw { code: 'SKIP_LIMIT_REACHED' };
      return { url: t.id, type: 'hls', quality: 'normal', expiresAt: null };
    },
    canPlay: () => true,
    onAuthRequired: () => undefined,
  });
  const check = createAutoplay(() => access);
  store.subscribe(() => void check());
}
const at = async (sec: number) => {
  events.onTime(sec);
  await settle();
};

describe('avtomatik davom ettirish (veb)', () => {
  beforeEach(() => {
    failSkip = false;
    useSettings.setState({ autoplay: true, hideExplicit: false });
    useOqim.getState().set({ sessionId: null, seed: null });
    oqim.start.mockReset().mockResolvedValue({
      sessionId: 's1',
      settings: useOqim.getState().settings,
      relaxed: [],
      tracks: [4, 5, 9].map(track),
    });
    social.startRadio.mockReset();
  });

  it("albom oxirida to'lqin qo'shiladi va keyingi trekda kontekst almashadi", async () => {
    setup();
    await store.getState().playQueue(album, 2, 'album', 'a1');
    await at(1);
    expect(oqim.start).not.toHaveBeenCalled();
    await at(5);
    await at(6);
    expect(oqim.start).toHaveBeenCalledTimes(1);
    expect(oqim.start.mock.calls[0]![1]).toEqual({ type: 'album', id: 'a1' });
    expect(store.getState()).toMatchObject({ source: 'album', contextId: 'a1' });
    events.onEnded();
    await settle();
    expect(store.getState()).toMatchObject({ index: 3, source: 'oqim', handover: null });
    expect(isOqimPlaying(store.getState())).toBe(true);
    expect(useOqim.getState().seed?.title).toBe('Albom nomi');
  });

  it('skip limiti rad etsa — albom konteksti va kutilayotgan davom joyida qoladi', async () => {
    setup();
    await store.getState().playQueue(album, 2, 'album', 'a1');
    await at(5);
    failSkip = true;
    await store.getState().next();
    expect(store.getState()).toMatchObject({ index: 2, source: 'album', contextId: 'a1' });
    expect(store.getState().handover?.keys).toHaveLength(3);
  });

  it("18+ yashirilgan bo'lsa qo'shilmaydi; sozlama o'chirilsa davom olib tashlanadi", async () => {
    setup();
    useSettings.setState({ hideExplicit: true });
    await store.getState().playQueue(album, 2, 'album', 'a1');
    await at(5);
    expect(store.getState().queue).toHaveLength(5);
    useSettings.setState({ autoplay: false });
    await at(6);
    expect(store.getState().queue).toHaveLength(3);
    expect(store.getState().handover).toBeNull();
  });

  it('takrorlash yoqiq yoki mehmon — aralashmaydi', async () => {
    setup();
    store.setState({ repeat: 'all' });
    await store.getState().playQueue(album, 2, 'album', 'a1');
    await at(5);
    setup({ authed: false, canPlay: true, canTune: true });
    await store.getState().playQueue(album, 2, 'album', 'a1');
    await at(5);
    expect(oqim.start).not.toHaveBeenCalled();
  });
});
