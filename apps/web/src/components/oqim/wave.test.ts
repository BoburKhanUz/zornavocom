import type { TrackSummary } from '@zornavo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';

const track = (n: number): TrackSummary => ({
  id: `t${n}`,
  title: `T${n}`,
  durationSec: 200,
  explicit: false,
  coverUrl: null,
  artists: [],
  album: null,
  playCount: 0,
});

const store = createStore(() => ({
  queue: [] as Array<{ key: string; track: TrackSummary }>,
  index: 0,
  source: 'other' as string,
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
  clearUpcoming: vi.fn(() => store.setState((s) => ({ queue: s.queue.slice(0, s.index + 1) }))),
}));

const oqim = { start: vi.fn(), next: vi.fn(), feedback: vi.fn(), setDislike: vi.fn() };
const social = { startRadio: vi.fn(), radioNext: vi.fn() };
const openLogin = vi.fn();
const toast = vi.fn();
vi.mock('@/stores/toast', () => ({ toast }));
vi.mock('@/lib/api', () => ({ api: { oqim, social } }));
vi.mock('@/stores/player-instance', () => ({ getPlayerStore: () => store, usePlayer: () => null }));
vi.mock('@/stores/ui', () => ({ useUi: { getState: () => ({ openLogin }) } }));
vi.mock('@/lib/listener-config', () => ({ useFlag: () => true }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const w = await import('./wave');
const { useOqim } = await import('./oqim-store');
const { useRadio, isRadioPlaying } = await import('@/components/social/radio');
const def = { activity: null, familiarity: 'mixed' as const, moods: [], languages: [] };
const tuned = { ...def, moods: ['calm' as const] };
const oqimBatch = (sid: string, seed: object | null = null) => ({
  sessionId: sid,
  settings: def,
  tracks: [track(1), track(2)],
  relaxed: [],
  seedTrackId: null,
  seed,
});

describe("to'lqin — yagona marshrut (startWave)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.setState({ queue: [], index: 0, source: 'other', contextId: null });
    useOqim.setState({ sessionId: null, seed: null, settings: tuned });
    useRadio.setState({ sessionId: null, seed: null });
  });

  it('mehmon — kirish oynasi, hech qaysi dvigatel chaqirilmaydi', async () => {
    expect(
      await w.startWave(
        { type: 'artist', id: 'a1', title: 'A' },
        { authed: false, canPlay: true, canTune: true },
      ),
    ).toEqual({ route: 'login', count: 0 });
    expect(openLogin).toHaveBeenCalledWith('play');
    expect(oqim.start).not.toHaveBeenCalled();
    expect(social.startRadio).not.toHaveBeenCalled();
  });

  it('Premium (sozlay oladi) — oqim foydalanuvchi sozlamasi bilan', async () => {
    oqim.start.mockResolvedValue(oqimBatch('o1', { type: 'album', id: 'b1', title: 'Albom' }));
    const r = await w.startWave(
      { type: 'album', id: 'b1', title: 'Albom' },
      { authed: true, canPlay: true, canTune: true },
    );
    expect(r).toEqual({ route: 'oqim', count: 2 });
    expect(oqim.start).toHaveBeenCalledWith(tuned, { type: 'album', id: 'b1' });
    expect(store.getState()).toMatchObject({ source: 'oqim', contextId: 'oqim:o1' });
  });

  it('tuning_premium (bepul) — oqim standart sozlama bilan', async () => {
    oqim.start.mockResolvedValue(oqimBatch('o2'));
    await w.startWave(
      { type: 'track', track: track(7) },
      { authed: true, canPlay: true, canTune: false },
    );
    expect(oqim.start).toHaveBeenCalledWith(def, { type: 'track', id: 't7' });
  });

  it("premium rejimi (bepul) — bepul radio dvigateli o'sha urug' bilan, source=radio", async () => {
    social.startRadio.mockResolvedValue({
      sessionId: 'r1',
      seed: { type: 'artist', id: 'a1', title: 'Artist' },
      tracks: [track(1), track(2), track(3)],
    });
    const r = await w.startWave(
      { type: 'artist', id: 'a1', title: 'Artist' },
      { authed: true, canPlay: false, canTune: false },
    );
    expect(r).toEqual({ route: 'radio', count: 3 });
    expect(oqim.start).not.toHaveBeenCalled();
    expect(social.startRadio).toHaveBeenCalledWith('artist', 'a1');
    expect(store.getState()).toMatchObject({ source: 'radio', contextId: 'radio:r1' });
    expect(useRadio.getState().seed).toEqual({ type: 'artist', id: 'a1', title: 'Artist' });
    expect(isRadioPlaying()).toBe(true);
  });

  it("bepul radio: urug' trek ijroda bo'lsa — to'xtamaydi, keyingi navbat almashtiriladi", async () => {
    store.setState({
      queue: [
        { key: 'a', track: track(3) },
        { key: 'b', track: track(9) },
      ],
      index: 0,
      source: 'album',
      contextId: 'alb',
    });
    social.startRadio.mockResolvedValue({
      sessionId: 'r2',
      seed: { type: 'track', id: 't3', title: 'T3' },
      tracks: [track(3), track(4), track(5)],
    });
    await w.startWave(
      { type: 'track', track: track(3) },
      { authed: true, canPlay: false, canTune: false },
    );
    expect(store.getState().playQueue).not.toHaveBeenCalled();
    expect(store.getState().queue.map((q) => q.key)).toEqual(['a', 'xt4', 'xt5']);
    expect(store.getState()).toMatchObject({ source: 'radio', contextId: 'radio:r2', index: 0 });
  });

  it("yorliqlar va urug'", () => {
    expect(w.waveLabelKey('track')).toBe('fromTrack');
    expect(w.waveLabelKey('artist')).toBe('fromArtist');
    expect(w.waveLabelKey('album')).toBe('fromAlbum');
    expect(w.waveSeedOf({ type: 'track', track: track(2) })).toEqual({
      type: 'track',
      id: 't2',
      title: 'T2',
    });
  });

  it('xabarlar: bepul dvigatel — taklif + "Premium olish" (/premium); oqim — "To\'lqin boshlandi"', async () => {
    const t = (k: string, v?: { title: string }) => (v ? `${k}:${v.title}` : k);
    const goPremium = vi.fn();
    social.startRadio.mockResolvedValue({
      sessionId: 'r3',
      seed: { type: 'album', id: 'b1', title: 'Albom' },
      tracks: [track(1)],
    });
    await w.startWaveWithToast(
      { type: 'album', id: 'b1', title: 'Albom' },
      { authed: true, canPlay: false, canTune: false, upsell: true },
      t,
      goPremium,
    );
    expect(toast).toHaveBeenLastCalledWith({
      message: 'waveUpsell',
      action: { label: 'getPremium', onClick: goPremium },
    });
    // listener.oqim o'chiq — bepul dvigatel, taklifsiz.
    await w.startWaveWithToast(
      { type: 'album', id: 'b1', title: 'Albom' },
      { authed: true, canPlay: false, canTune: false, upsell: false },
      t,
      goPremium,
    );
    expect(toast).toHaveBeenLastCalledWith({ message: 'fromTrackStarted:Albom' });
    oqim.start.mockResolvedValue(oqimBatch('o3', { type: 'artist', id: 'a1', title: 'A' }));
    await w.startWaveWithToast(
      { type: 'artist', id: 'a1', title: 'A' },
      { authed: true, canPlay: true, canTune: true, upsell: true },
      t,
      goPremium,
    );
    expect(toast).toHaveBeenLastCalledWith({ message: 'fromTrackStarted:A' });
    expect(goPremium).not.toHaveBeenCalled();
  });
});
