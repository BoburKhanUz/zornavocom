import type { TrackSummary } from '@zornavo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';

const track = (n: number): TrackSummary => ({
  id: `t${n}`,
  title: `T${n}`,
  durationSec: 100,
  explicit: false,
  coverUrl: null,
  artists: [],
  album: null,
  playCount: 0,
});

const state = {
  queue: [] as Array<{ key: string; track: TrackSummary }>,
  index: 0,
  source: 'radio' as string,
  contextId: null as string | null,
  playQueue: vi.fn(
    async (tracks: TrackSummary[], _i: number, source: string, contextId: string) => {
      store.setState({
        queue: tracks.map((t, i) => ({ key: `k${i}`, track: t })),
        index: 0,
        source,
        contextId,
      });
    },
  ),
  addToQueue: vi.fn((t: TrackSummary) =>
    store.setState((s) => ({ queue: [...s.queue, { key: `x${t.id}`, track: t }] })),
  ),
};
const store = createStore(() => state);

const startRadio = vi.fn();
const radioNext = vi.fn();
vi.mock('@/lib/api', () => ({
  api: {
    social: {
      startRadio: (...a: unknown[]) => startRadio(...a),
      radioNext: (...a: unknown[]) => radioNext(...a),
    },
  },
}));
vi.mock('@/stores/player-instance', () => ({ getPlayerStore: () => store }));

const radio = await import('./radio');

describe('radio — cheksiz navbat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    radio.useRadio.setState({ sessionId: null, fetching: false });
  });

  it('boshlash: navbat radio manbasi va sessiya konteksti bilan', async () => {
    startRadio.mockResolvedValue({
      sessionId: 's1',
      seed: { type: 'track', id: 't1', title: 'T1' },
      tracks: [1, 2, 3, 4, 5, 6].map(track),
    });
    await radio.startRadio('track', 't1');
    expect(state.playQueue).toHaveBeenCalledWith(expect.any(Array), 0, 'radio', 'radio:s1');
    expect(radio.useRadio.getState().sessionId).toBe('s1');
  });

  it("oz qolganda keyingi to'plam qo'shiladi (takrorlarsiz), ko'p bo'lsa — so'ralmaydi", async () => {
    startRadio.mockResolvedValue({
      sessionId: 's2',
      seed: { type: 'artist', id: 'a', title: 'A' },
      tracks: [1, 2, 3, 4, 5, 6].map(track),
    });
    await radio.startRadio('artist', 'a');
    await radio.topUpRadio();
    expect(radioNext).not.toHaveBeenCalled();

    store.setState({ index: 3 });
    radioNext.mockResolvedValue({
      sessionId: 's2',
      seed: { type: 'artist', id: 'a', title: 'A' },
      tracks: [6, 7, 8].map(track),
    });
    await radio.topUpRadio();
    expect(radioNext).toHaveBeenCalledWith('s2');
    expect(store.getState().queue.map((q) => q.track.id)).toEqual([
      't1',
      't2',
      't3',
      't4',
      't5',
      't6',
      't7',
      't8',
    ]);
  });

  it("boshqa kontekst ijro etilsa yoki sessiya tugasa — to'xtaydi", async () => {
    radio.useRadio.setState({ sessionId: 's3' });
    store.setState({ source: 'album', contextId: 'alb', index: 5 });
    await radio.topUpRadio();
    expect(radioNext).not.toHaveBeenCalled();

    store.setState({ source: 'radio', contextId: 'radio:s3' });
    radioNext.mockRejectedValue({ statusCode: 404, code: 'RADIO_NOT_FOUND' });
    await radio.topUpRadio();
    expect(radio.useRadio.getState().sessionId).toBeNull();
  });
});
