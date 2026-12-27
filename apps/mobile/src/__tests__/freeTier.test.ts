import type { TrackSummary } from '@zornavo/shared';
import { TRACKS } from '@/api/mock/data';
import { mockPersonaEntitlement } from '@/api/mock/persona';
import { createPlayerStore } from '@/player/store';
import type { PlayerEngine } from '@/player/types';
import { useFreeTier } from '@/stores/freeTier';

const withUrl = (t: TrackSummary) => ({ ...t, url: `https://cdn.test/${t.id}.m3u8` });
const tracks = TRACKS.slice(0, 5).map(withUrl);

function engine(): PlayerEngine {
  const noop = async () => undefined;
  return {
    setup: noop,
    setQueue: noop,
    rebuildAround: noop,
    add: noop,
    remove: noop,
    replace: noop,
    move: noop,
    skipTo: noop,
    play: noop,
    pause: noop,
    seekTo: noop,
    setRepeat: noop,
    reset: noop,
    subscribe: () => () => undefined,
  } as unknown as PlayerEngine;
}

function setup(shuffleOnly: boolean, random = () => 0.99) {
  const onPremiumRequired = jest.fn();
  const store = createPlayerStore({
    engine: engine(),
    random,
    shuffleOnly: () => shuffleOnly,
    onPremiumRequired,
  });
  return { store, onPremiumRequired };
}

describe('bepul tarif: faqat aralash ijro (free_shuffle_only)', () => {
  it('albomda trek bosilsa — aralash, tasodifiy trekdan (tanlangan emas)', async () => {
    const { store } = setup(true);
    await store.getState().playQueue(tracks, 1, { playSource: 'album', contextId: 'a1' });
    expect(store.getState().shuffle).toBe(true);
    expect(store.getState().queue[0]!.id).toBe(tracks[4]!.id);
    expect(store.getState().originalOrder).toHaveLength(5);
  });

  it('qidiruv va artist — tanlangan trek; Premium — albomda ham tanlangan trek', async () => {
    const free = setup(true);
    await free.store.getState().playQueue(tracks, 2, { playSource: 'search' });
    expect(free.store.getState().shuffle).toBe(false);
    expect(free.store.getState().queue[free.store.getState().index]!.id).toBe(tracks[2]!.id);
    const premium = setup(false);
    await premium.store.getState().playQueue(tracks, 2, { playSource: 'album', contextId: 'a1' });
    expect(premium.store.getState().shuffle).toBe(false);
    expect(premium.store.getState().queue[premium.store.getState().index]!.id).toBe(tracks[2]!.id);
  });

  it('"Yoqqanlar": aralashni o\'chirib bo\'lmaydi — upsell', async () => {
    const { store, onPremiumRequired } = setup(true, () => 0);
    await store.getState().playQueue(tracks, 3, { playSource: 'library', contextId: 'liked' });
    await store.getState().toggleShuffle();
    expect(onPremiumRequired).toHaveBeenCalledWith('shuffle');
    expect(store.getState().shuffle).toBe(true);
  });

  it('"bittasini takrorlash" bepul tarifda yo\'q', async () => {
    const { store, onPremiumRequired } = setup(true);
    await store.getState().cycleRepeat();
    await store.getState().cycleRepeat();
    expect(store.getState().repeat).toBe('off');
    expect(onPremiumRequired).toHaveBeenCalledWith('repeat');
    const premium = setup(false);
    await premium.store.getState().cycleRepeat();
    await premium.store.getState().cycleRepeat();
    expect(premium.store.getState().repeat).toBe('one');
  });
});

describe('freeTier store va mock persona', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_MOCK_PERSONA;
  });
  it('upsell sabab bilan ochiladi/yopiladi', () => {
    useFreeTier.getState().openUpsell({ reason: 'skip', retryAt: 1000, limit: 6 });
    expect(useFreeTier.getState().upsell).toEqual({ reason: 'skip', retryAt: 1000, limit: 6 });
    useFreeTier.getState().closeUpsell();
    expect(useFreeTier.getState().upsell).toBeNull();
  });
  it('persona: free (standart), trial, premium', () => {
    expect(mockPersonaEntitlement(0)).toEqual({
      premium: false,
      shuffleOnly: true,
      trialEndsAt: null,
    });
    process.env.EXPO_PUBLIC_MOCK_PERSONA = 'trial';
    const t = mockPersonaEntitlement(0);
    expect(t.premium).toBe(true);
    expect(t.shuffleOnly).toBe(false);
    expect(t.trialEndsAt).not.toBeNull();
    process.env.EXPO_PUBLIC_MOCK_PERSONA = 'premium';
    expect(mockPersonaEntitlement(0)).toEqual({
      premium: true,
      shuffleOnly: false,
      trialEndsAt: null,
    });
  });
});
