import type { AdNextResult, PlayerEntitlements, ServedAd, TrackSummary } from '@zornavo/shared';
import { TRACKS } from '@/api/mock/data';
import type { MobileAdsApi } from '@/ads/api';
import { createMobileAdController } from '@/ads/controller';
import { createPlayerStore } from '@/player/store';
import type { PlayerEngine } from '@/player/types';

const noop = async () => undefined;
const engine: PlayerEngine = {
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
};

const withUrl = (t: TrackSummary) => ({ ...t, url: `https://cdn.test/${t.id}.m3u8` });
const tracks = TRACKS.slice(0, 6).map(withUrl);
const flush = () => new Promise((r) => setTimeout(r, 0));

const audioAd: ServedAd = {
  token: 'tok-0123456789',
  creativeId: '00000000-0000-4000-8000-000000000001',
  campaignId: '00000000-0000-4000-8000-000000000002',
  format: 'audio',
  placement: 'between_tracks',
  title: 'Ad',
  body: null,
  clickUrl: 'https://example.com/x',
  mediaUrl: 'https://cdn.example.com/ad.mp3',
  durationMs: 15_000,
  skippableAfterMs: 5_000,
};

const ent = (over: Partial<PlayerEntitlements> = {}): PlayerEntitlements => ({
  premium: false,
  allFreeMode: false,
  maxQuality: 'normal',
  skipLimitPerHour: 6,
  skipsRemaining: 6,
  adsEnabled: true,
  adFrequencyTracks: 2,
  offline: { allowed: false, maxDevices: 3, licenseDays: 30 },
  hideExplicit: false,
  oqimCanPlay: true,
  oqimCanTune: true,
  ...over,
});

function setup(next: AdNextResult = { ad: audioAd, reason: null }) {
  let t = 0;
  const api = {
    entitlements: jest.fn(),
    next: jest.fn(async () => next),
    impression: jest.fn(async () => ({ recorded: true })),
    click: jest.fn(async () => ({ recorded: true, clickUrl: 'https://example.com/x' })),
  };
  const opened: string[] = [];
  const onStart = jest.fn();
  const c = createMobileAdController({
    api: () => api as unknown as MobileAdsApi,
    openUrl: (u) => opened.push(u),
    onStart,
    now: () => t,
  });
  const store = createPlayerStore({ engine });
  c.attach(store);
  return { c, store, api, opened, onStart, advance: (ms: number) => (t += ms) };
}

describe('mobil reklama boshqaruvchisi', () => {
  it("serverdagi chastota bo'yicha reklamani navbatga qo'yadi, tugagach impression va olib tashlaydi", async () => {
    const { c, store, api, onStart, advance } = setup();
    c.applyEntitlements(ent());
    await store.getState().playQueue(tracks, 0);
    await flush();
    expect(api.next).not.toHaveBeenCalled();
    await store.getState().next();
    await flush();
    await flush();
    expect(api.next).toHaveBeenCalledWith('audio_skip');
    const q = store.getState().queue;
    expect(q[2]?.ad?.token).toBe('tok-0123456789');
    expect(q).toHaveLength(7);
    // Joriy trek tugadi → reklama
    await store.getState().next();
    expect(c.store.getState().current?.token).toBe('tok-0123456789');
    expect(onStart).toHaveBeenCalled();
    // O'tkazib bo'lmaydi (5 s gacha)
    store.setState({ position: 2 });
    expect(c.canSkip()).toBe(false);
    advance(15_000);
    await store.getState().next();
    await flush();
    expect(api.impression).toHaveBeenCalledWith({
      token: 'tok-0123456789',
      viewedMs: 15_000,
      completed: true,
      skipped: false,
    });
    expect(c.store.getState().current).toBeNull();
    expect(store.getState().queue.some((i) => i.ad)).toBe(false);
    expect(store.getState().queue[store.getState().index]?.id).toBe(tracks[2]!.id);
  });

  it("o'tkazish skippableAfterMs dan keyin → skipped impression; skip limiti sarflanmaydi", async () => {
    const { c, store, api } = setup();
    c.applyEntitlements(ent({ adFrequencyTracks: 1 }));
    await store.getState().playQueue(tracks, 0);
    await flush();
    await flush();
    await store.getState().next();
    expect(c.store.getState().current).not.toBeNull();
    store.setState({ position: 6 });
    expect(c.canSkip()).toBe(true);
    await c.skip();
    await flush();
    expect(api.impression).toHaveBeenCalledWith(
      expect.objectContaining({ completed: false, skipped: true }),
    );
    expect(store.getState().skipLog).toHaveLength(0);
  });

  it("premium / ads_enabled=false / chastota yo'q — reklama so'ralmaydi", async () => {
    for (const e of [
      ent({ premium: true }),
      ent({ adsEnabled: false, adFrequencyTracks: null }),
      null,
    ]) {
      const { c, store, api } = setup();
      c.applyEntitlements(e);
      await store.getState().playQueue(tracks, 0);
      for (let i = 0; i < 4; i++) await store.getState().next();
      await flush();
      expect(api.next).not.toHaveBeenCalled();
    }
  });

  it("server reklama bermasa (no_fill) navbat o'zgarmaydi; bosish faqat xavfsiz havolani ochadi", async () => {
    const { c, store, api, opened } = setup({ ad: null, reason: 'no_fill' });
    c.applyEntitlements(ent({ adFrequencyTracks: 1 }));
    await store.getState().playQueue(tracks, 0);
    await flush();
    expect(api.next).toHaveBeenCalled();
    expect(store.getState().queue).toHaveLength(6);
    await c.click(audioAd);
    expect(opened).toEqual(['https://example.com/x']);
    api.click.mockResolvedValueOnce({ recorded: true, clickUrl: 'javascript:alert(1)' });
    await c.click({ ...audioAd, clickUrl: null });
    expect(opened).toHaveLength(1);
  });

  it("navbatdagi oxirgi trekdan keyin reklama qo'yilmaydi — trek qo'shilganda qo'yiladi (navbat reklama bilan tugamaydi)", async () => {
    const { c, store, api } = setup();
    c.applyEntitlements(ent({ adFrequencyTracks: 3 }));
    const three = tracks.slice(0, 3);
    await store.getState().playQueue(three, 0);
    await store.getState().next();
    await store.getState().next();
    await flush();
    await flush();
    // 3-trek — oxirgisi: reklama so'ralmaydi, navbat o'zgarmaydi
    expect(api.next).not.toHaveBeenCalled();
    expect(store.getState().queue).toHaveLength(3);
    // Navbatga trek qo'shildi → reklama joriy trekdan keyin
    await store.getState().addToQueue(tracks[3]!);
    await flush();
    await flush();
    expect(api.next).toHaveBeenCalledTimes(1);
    const q = store.getState().queue;
    expect(q.map((i) => (i.ad ? 'ad' : i.id))).toEqual([
      three[0]!.id,
      three[1]!.id,
      three[2]!.id,
      'ad',
      tracks[3]!.id,
    ]);
  });

  it('navbat reklama bilan tugasa: impression, "Reklama" paneli yopiladi, oldingi trekka ijrosiz qaytadi', async () => {
    const { c, store, api, advance } = setup();
    c.applyEntitlements(ent({ adFrequencyTracks: 1 }));
    await store.getState().playQueue(tracks.slice(0, 2), 0);
    await flush();
    await flush();
    expect(store.getState().queue[1]?.ad).toBeDefined();
    // Reklamadan keyingi trek navbatdan olib tashlandi → reklama oxirgi bo'lib qoldi
    await store.getState().removeFromQueue(2);
    await store.getState().next();
    expect(c.store.getState().current).not.toBeNull();
    advance(15_000);
    store.getState().handleEngineEvent({ type: 'queueEnded' });
    await flush();
    await flush();
    expect(api.impression).toHaveBeenCalledWith({
      token: 'tok-0123456789',
      viewedMs: 15_000,
      completed: true,
      skipped: false,
    });
    expect(c.store.getState().current).toBeNull();
    const s = store.getState();
    expect(s.queue.some((i) => i.ad)).toBe(false);
    expect(s.queue[s.index]?.id).toBe(tracks[0]!.id);
    expect(s.status).toBe('paused');
    expect(s.position).toBe(0);
    // Qaytish trek sifatida sanalmaydi — yangi reklama so'ralmaydi
    expect(api.next).toHaveBeenCalledTimes(1);
  });

  it("foydalanuvchi reklamaga o'tkazsa server ruxsati reklamadan keyingi trek uchun so'raladi (reklamaning oqimi yo'q)", async () => {
    const api = {
      next: jest.fn(async () => ({ ad: audioAd, reason: null })),
      impression: jest.fn(async () => ({ recorded: true })),
      click: jest.fn(),
    };
    const c = createMobileAdController({
      api: () => api as unknown as MobileAdsApi,
      openUrl: () => undefined,
    });
    const authorizeSkip = jest.fn(async (_item: { id: string }) => ({
      ok: true as const,
      stream: { url: 'https://cdn.test/fresh.m3u8', expiresAt: null, gainDb: null },
    }));
    const store = createPlayerStore({ engine, authorizeSkip });
    c.attach(store);
    c.applyEntitlements(ent({ adFrequencyTracks: 1 }));
    await store.getState().playQueue(tracks.slice(0, 3), 0);
    await flush();
    await flush();
    expect(store.getState().queue[1]?.ad).toBeDefined();
    expect(await store.getState().next({ userInitiated: true })).toBe(true);
    expect(authorizeSkip).toHaveBeenCalledTimes(1);
    expect(authorizeSkip.mock.calls[0]![0].id).toBe(tracks[1]!.id);
    expect(c.store.getState().current).not.toBeNull();
    // Yangi imzolangan havola reklamaga emas, keyingi trekka
    const q = store.getState().queue;
    expect(q[1]?.url).toBe('https://cdn.example.com/ad.mp3');
    expect(q[2]?.url).toBe('https://cdn.test/fresh.m3u8');
    expect(store.getState().skipLog).toHaveLength(1);
  });

  it("navbatda faqat reklama qolgan bo'lsa tugagach navbat tozalanadi (bitta impression)", async () => {
    const { c, store, api } = setup();
    c.applyEntitlements(ent({ adFrequencyTracks: 1 }));
    await store.getState().playQueue(tracks.slice(0, 2), 0);
    await flush();
    await flush();
    await store.getState().next();
    // Reklama joriy; atrofidagi treklar olib tashlanadi
    await store.getState().removeFromQueue(2);
    await store.getState().removeFromQueue(0);
    expect(store.getState().queue).toHaveLength(1);
    store.getState().handleEngineEvent({ type: 'queueEnded' });
    await flush();
    await flush();
    expect(c.store.getState().current).toBeNull();
    expect(store.getState().queue).toHaveLength(0);
    expect(api.impression).toHaveBeenCalledTimes(1);
  });
});

describe('reklama vaqtida lock screen / quloqchin buyruqlari', () => {
  async function onAd(over: Partial<ServedAd> = {}) {
    const ctx = setup({ ad: { ...audioAd, ...over }, reason: null });
    ctx.c.applyEntitlements(ent({ adFrequencyTracks: 1 }));
    await ctx.store.getState().playQueue(tracks, 0);
    await flush();
    await flush();
    await ctx.store.getState().next();
    expect(ctx.c.store.getState().current).not.toBeNull();
    return ctx;
  }
  const remote = (
    store: ReturnType<typeof setup>['store'],
    action: 'next' | 'previous' | 'seek' | 'pause' | 'play',
    position?: number,
  ) => store.getState().handleEngineEvent({ type: 'remote', action, position });

  it('"keyingi" skippableAfterMs gacha reklamani o\'tkazmaydi; "oldingi" va surish e\'tiborsiz', async () => {
    const { store, api } = await onAd();
    const adIndex = store.getState().index;
    store.setState({ position: 2 });
    remote(store, 'next');
    remote(store, 'previous');
    remote(store, 'seek', 14);
    await flush();
    expect(store.getState().index).toBe(adIndex);
    expect(store.getState().queue[adIndex]?.ad).toBeTruthy();
    expect(store.getState().position).toBe(2);
    expect(api.impression).not.toHaveBeenCalled();
    expect(store.getState().skipLog).toHaveLength(0);
  });

  it('skippableAfterMs dan keyin "keyingi" — reklama o\'tkaziladi (skipped impression, skip limiti sarflanmaydi)', async () => {
    const { store, api } = await onAd();
    store.setState({ position: 5 });
    remote(store, 'next');
    await flush();
    await flush();
    expect(store.getState().queue[store.getState().index]?.ad).toBeUndefined();
    expect(api.impression).toHaveBeenCalledWith(
      expect.objectContaining({ skipped: true, completed: false }),
    );
    expect(store.getState().skipLog).toHaveLength(0);
  });

  it("o'tkazib bo'lmaydigan kreativ (skippableAfterMs=null) — \"keyingi\" hech qachon o'tkazmaydi", async () => {
    const { store, api } = await onAd({ skippableAfterMs: null });
    store.setState({ position: 14 });
    remote(store, 'next');
    await flush();
    expect(store.getState().queue[store.getState().index]?.ad).toBeTruthy();
    expect(api.impression).not.toHaveBeenCalled();
  });

  it('play/pause reklama vaqtida ham ishlaydi; reklamadan keyin "keyingi" odatdagidek', async () => {
    const pause = jest.spyOn(engine, 'pause');
    const { store, advance } = await onAd();
    remote(store, 'pause');
    await flush();
    expect(pause).toHaveBeenCalled();
    advance(15_000);
    await store.getState().next(); // reklama tugadi
    await flush();
    const at = store.getState().index;
    remote(store, 'next');
    await flush();
    expect(store.getState().index).toBe(at + 1);
    pause.mockRestore();
  });

  it("boshqaruvchi uzilgan bo'lsa ham store reklamani himoya qiladi", async () => {
    const store = createPlayerStore({ engine });
    const adItem = { ...tracks[1]!, ad: audioAd };
    await store.getState().playQueue([tracks[0]!, adItem, tracks[2]!], 1);
    store.setState({ position: 10 });
    for (const a of ['next', 'previous', 'seek'] as const) remote(store, a, 0);
    await flush();
    expect(store.getState().index).toBe(1);
    expect(store.getState().position).toBe(10);
  });
});
