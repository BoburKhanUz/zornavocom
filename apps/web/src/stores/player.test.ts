import type { TrackSummary } from '@zornavo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioEngineLike, EngineEvents } from '@/lib/audio/engine';
import { createPlayerStore, shuffleKeepingFirst, type PlayerDeps } from './player';

const track = (n: number, explicit = false): TrackSummary => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  title: `Trek ${n}`,
  durationSec: 200,
  explicit,
  coverUrl: null,
  artists: [],
  album: null,
  playCount: 0,
});

class FakeEngine implements AudioEngineLike {
  events!: EngineEvents;
  loaded: string[] = [];
  loadOpts: Array<{ autoplay: boolean; crossfadeSec?: number; startAt?: number }> = [];
  preloaded: string[] = [];
  playing = false;
  position = 0;
  volume = 1;
  muted = false;
  setListeners(e: EngineEvents) {
    this.events = e;
  }
  async preload(stream: { url: string }) {
    this.preloaded.push(stream.url);
  }
  async load(
    stream: { url: string },
    opts: { autoplay: boolean; crossfadeSec?: number; startAt?: number },
  ) {
    this.loaded.push(stream.url);
    this.loadOpts.push(opts);
    this.position = 0;
    if (opts.autoplay) await this.play();
  }
  async play() {
    this.playing = true;
    this.events.onPlaying(true);
  }
  pause() {
    this.playing = false;
    this.events.onPlaying(false);
  }
  seek(s: number) {
    this.position = s;
    this.events.onTime(s);
  }
  setVolume(v: number, m: boolean) {
    this.volume = v;
    this.muted = m;
  }
  stop() {}
}

let engine: FakeEngine;
let authed: boolean;
let deps: PlayerDeps;
const tracks = [1, 2, 3, 4, 5].map((n) => track(n));

function setup(extra: Partial<PlayerDeps> = {}) {
  engine = new FakeEngine();
  deps = {
    engine,
    resolveStream: async (t) => ({
      url: `stream:${t.title}`,
      type: 'hls',
      quality: 'normal',
      expiresAt: null,
    }),
    canPlay: () => authed,
    onAuthRequired: vi.fn(),
    ...extra,
  };
  return createPlayerStore(deps);
}

beforeEach(() => {
  authed = true;
});

describe('player store', () => {
  it('kirmagan foydalanuvchi uchun ijro o‘rniga kirish so‘raladi', async () => {
    authed = false;
    const store = setup();
    await store.getState().playQueue(tracks, 0);
    expect(deps.onAuthRequired).toHaveBeenCalledOnce();
    expect(store.getState().queue).toHaveLength(0);
    expect(engine.loaded).toHaveLength(0);
  });

  it('navbatni ijro qiladi va keyingi/oldingiga o‘tadi', async () => {
    const store = setup();
    await store.getState().playQueue(tracks, 1, 'album');
    expect(store.getState().index).toBe(1);
    expect(store.getState().isPlaying).toBe(true);
    expect(store.getState().source).toBe('album');
    expect(engine.loaded.at(-1)).toBe('stream:Trek 2');
    await store.getState().next();
    expect(engine.loaded.at(-1)).toBe('stream:Trek 3');
    await store.getState().prev();
    expect(engine.loaded.at(-1)).toBe('stream:Trek 2');
  });

  it('3 soniyadan keyin "oldingi" trekni boshiga qaytaradi', async () => {
    const store = setup();
    await store.getState().playQueue(tracks, 2);
    engine.events.onTime(10);
    await store.getState().prev();
    expect(store.getState().index).toBe(2);
    expect(engine.position).toBe(0);
  });

  it('repeat: off → all → one va oxirida to‘xtaydi', async () => {
    const store = setup();
    await store.getState().playQueue(tracks, 4);
    engine.events.onEnded();
    await vi.waitFor(() => expect(store.getState().isPlaying).toBe(false));
    expect(store.getState().index).toBe(4);

    store.getState().cycleRepeat();
    expect(store.getState().repeat).toBe('all');
    await store.getState().play();
    engine.events.onEnded();
    await vi.waitFor(() => expect(store.getState().index).toBe(0));

    store.getState().cycleRepeat();
    expect(store.getState().repeat).toBe('one');
    const loads = engine.loaded.length;
    engine.events.onTime(50);
    engine.events.onEnded();
    await vi.waitFor(() => expect(engine.position).toBe(0));
    expect(engine.loaded.length).toBe(loads);
    expect(store.getState().index).toBe(0);
  });

  it('shuffle joriy trekni saqlaydi va o‘chirilganda asl tartib tiklanadi', async () => {
    let seed = 0.3;
    const store = setup({ random: () => (seed = (seed * 9301 + 0.49297) % 1) });
    await store.getState().playQueue(tracks, 2);
    store.getState().toggleShuffle();
    const s = store.getState();
    expect(s.shuffle).toBe(true);
    expect(s.index).toBe(0);
    expect(s.queue[0]!.track.title).toBe('Trek 3');
    expect(s.queue.map((q) => q.track.title).sort()).toEqual(tracks.map((t) => t.title).sort());
    store.getState().toggleShuffle();
    expect(store.getState().queue.map((q) => q.track.title)).toEqual(tracks.map((t) => t.title));
    expect(store.getState().index).toBe(2);
  });

  it('navbatga qo‘shish, keyingisi qilib qo‘yish, ko‘chirish va o‘chirish', async () => {
    const store = setup();
    await store.getState().playQueue(tracks.slice(0, 3), 0);
    store.getState().addToQueue(track(9));
    store.getState().playNext(track(8));
    expect(store.getState().queue.map((q) => q.track.title)).toEqual([
      'Trek 1',
      'Trek 8',
      'Trek 2',
      'Trek 3',
      'Trek 9',
    ]);
    store.getState().move(4, 1);
    expect(store.getState().queue.map((q) => q.track.title)).toEqual([
      'Trek 1',
      'Trek 9',
      'Trek 8',
      'Trek 2',
      'Trek 3',
    ]);
    store.getState().move(0, 2); // joriy trek ko'chsa index ham ko'chadi
    expect(store.getState().index).toBe(2);
    store.getState().removeAt(0);
    expect(store.getState().queue).toHaveLength(4);
    expect(store.getState().index).toBe(1);
    store.getState().removeAt(1); // joriy trekni o'chirib bo'lmaydi
    expect(store.getState().queue).toHaveLength(4);
  });

  it('seek davomiylik bilan cheklanadi, ovoz va mute', async () => {
    const store = setup();
    await store.getState().playQueue(tracks, 0);
    store.getState().seek(9999);
    expect(store.getState().position).toBe(200);
    store.getState().seek(-5);
    expect(store.getState().position).toBe(0);
    store.getState().setVolume(0.3);
    expect(engine.volume).toBe(0.3);
    store.getState().toggleMute();
    expect(engine.muted).toBe(true);
    store.getState().setVolume(0);
    expect(store.getState().muted).toBe(true);
  });

  it('18+ yashirilganda explicit treklar navbatga tushmaydi', async () => {
    const store = setup({ hideExplicit: () => true });
    await store.getState().playQueue([track(1), track(2, true), track(3)], 0);
    expect(store.getState().queue.map((q) => q.track.title)).toEqual(['Trek 1', 'Trek 3']);
  });

  it('oqim xatosi saqlanadi va play qayta yuklaydi', async () => {
    let failOnce = true;
    const onError = vi.fn();
    const store = setup({
      onError,
      resolveStream: async (t) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('boom');
        }
        return { url: `stream:${t.title}`, type: 'hls', quality: 'normal', expiresAt: null };
      },
    });
    await store.getState().playQueue(tracks, 0);
    expect(store.getState().error).toBe('boom');
    expect(onError).toHaveBeenCalledWith('boom');
    await store.getState().play();
    expect(store.getState().error).toBeNull();
    expect(engine.loaded).toEqual(['stream:Trek 1']);
  });

  it('shuffleKeepingFirst birinchi elementni boshida qoldiradi', () => {
    const out = shuffleKeepingFirst([1, 2, 3, 4, 5], 3, () => 0.5);
    expect(out[0]).toBe(4);
    expect([...out].sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('uyqu taymeri, crossfade va gapless', () => {
  beforeEach(() => {
    authed = true;
  });

  it("N daqiqadan keyin ijroni to'xtatadi va bekor qilinadi", async () => {
    vi.useFakeTimers();
    try {
      const onSleep = vi.fn();
      const store = setup({ onSleep });
      await store.getState().playQueue(tracks, 0);
      store.getState().setSleepTimer(15);
      expect(store.getState().sleepEndsAt).toBeGreaterThan(Date.now());
      vi.advanceTimersByTime(14 * 60_000);
      expect(store.getState().isPlaying).toBe(true);
      vi.advanceTimersByTime(60_000);
      expect(store.getState().isPlaying).toBe(false);
      expect(store.getState().sleepEndsAt).toBeNull();
      expect(onSleep).toHaveBeenCalledOnce();

      await store.getState().play();
      store.getState().setSleepTimer(5);
      store.getState().setSleepTimer(null);
      vi.advanceTimersByTime(10 * 60_000);
      expect(store.getState().isPlaying).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('"trek oxirida" — keyingi trekka o\'tmay to\'xtaydi', async () => {
    const store = setup();
    await store.getState().playQueue(tracks, 0);
    store.getState().setSleepTimer('track');
    await store.getState().next(true);
    expect(store.getState().index).toBe(0);
    expect(store.getState().isPlaying).toBe(false);
    expect(store.getState().sleepAtTrackEnd).toBe(false);
  });

  it("gapless: oxiriga yaqin keyingi trek oldindan yuklanadi va qayta so'ralmaydi", async () => {
    const resolve = vi.fn(async (t: TrackSummary) => ({
      url: `stream:${t.title}`,
      type: 'hls' as const,
      quality: 'normal' as const,
      expiresAt: null,
    }));
    const store = setup({
      resolveStream: resolve,
      audioPrefs: () => ({ crossfadeSec: 0, gapless: true }),
    });
    await store.getState().playQueue(tracks, 0);
    store.setState({ duration: 200 });
    engine.events.onTime(100);
    expect(engine.preloaded).toEqual([]);
    engine.events.onTime(190);
    engine.events.onTime(191);
    await Promise.resolve();
    await Promise.resolve();
    expect(engine.preloaded).toEqual(['stream:Trek 2']);
    expect(resolve).toHaveBeenCalledTimes(2);
    await store.getState().next(true);
    expect(resolve).toHaveBeenCalledTimes(2); // oldindan olingan oqim ishlatildi
    expect(engine.loaded.at(-1)).toBe('stream:Trek 2');
  });

  it('crossfade: oxirgi N soniyada keyingi trek crossfade bilan boshlanadi (bir marta)', async () => {
    const store = setup({ audioPrefs: () => ({ crossfadeSec: 6, gapless: false }) });
    await store.getState().playQueue(tracks, 0);
    store.setState({ duration: 200 });
    engine.events.onTime(195);
    await vi.waitFor(() => expect(store.getState().index).toBe(1));
    await vi.waitFor(() => expect(engine.loaded.at(-1)).toBe('stream:Trek 2'));
    expect(engine.loadOpts.at(-1)).toMatchObject({ autoplay: true, crossfadeSec: 5 });
    engine.events.onTime(196);
    expect(engine.loaded).toHaveLength(2);
  });

  it('crossfade: repeat one va navbat oxirida ishlamaydi', async () => {
    const store = setup({ audioPrefs: () => ({ crossfadeSec: 6, gapless: true }) });
    await store.getState().playQueue(tracks.slice(0, 1), 0);
    store.setState({ duration: 200 });
    engine.events.onTime(197);
    await Promise.resolve();
    expect(engine.loaded).toHaveLength(1);
    expect(engine.preloaded).toEqual([]);
  });
});

describe('imzolangan havola muddati (MEDIA_URL_TTL_SEC)', () => {
  const T0 = Date.parse('2026-12-23T10:00:00Z');
  function signed(clock: { t: number }) {
    let n = 0;
    return vi.fn(async (t: TrackSummary) => ({
      url: `https://cdn.test/${t.title}?sig=${++n}`,
      type: 'hls' as const,
      quality: 'normal' as const,
      expiresAt: new Date(clock.t + 300_000).toISOString(),
    }));
  }
  const flushAll = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };

  it('CDN 401/403 → yangi havola, joriy pozitsiyadan qayta yuklanadi (bir marta)', async () => {
    const clock = { t: T0 };
    const resolveStream = signed(clock);
    const onError = vi.fn();
    const store = setup({ resolveStream, onError, now: () => clock.t });
    await store.getState().playQueue(tracks, 0);
    engine.events.onTime(120);
    engine.events.onStreamExpired!();
    await flushAll();
    expect(resolveStream).toHaveBeenCalledTimes(2);
    expect(engine.loaded).toEqual([
      'https://cdn.test/Trek 1?sig=1',
      'https://cdn.test/Trek 1?sig=2',
    ]);
    expect(engine.loadOpts[1]).toMatchObject({ autoplay: true, startAt: 120 });
    expect(store.getState().index).toBe(0);
    expect(onError).not.toHaveBeenCalled();
    // Darhol yana 403 — ikkinchi marta takrorlanmaydi, xato ko'rsatiladi.
    engine.events.onStreamExpired!();
    await flushAll();
    expect(resolveStream).toHaveBeenCalledTimes(2);
    expect(store.getState().error).toBe('HTTP 403');
    expect(onError).toHaveBeenCalledWith('HTTP 403');
  });

  it("uzoq pauzadan keyin play — havola eskirgan bo'lsa yangilanadi va pozitsiyadan davom etadi", async () => {
    const clock = { t: T0 };
    const resolveStream = signed(clock);
    const store = setup({ resolveStream, now: () => clock.t });
    await store.getState().playQueue(tracks, 0);
    engine.events.onTime(80);
    store.getState().pause();
    // 2 daqiqadan keyin — havola hali amal qiladi: oddiy davom.
    clock.t += 120_000;
    await store.getState().play();
    expect(resolveStream).toHaveBeenCalledTimes(1);
    store.getState().pause();
    // 10 daqiqadan keyin — eskirgan: yangi havola + startAt.
    clock.t += 600_000;
    await store.getState().play();
    expect(resolveStream).toHaveBeenCalledTimes(2);
    expect(engine.loadOpts.at(-1)).toMatchObject({ autoplay: true, startAt: 80 });
    expect(store.getState().isPlaying).toBe(true);
  });

  it("media xatosi: havola eskirgan bo'lsa qayta imzolanadi, aks holda odatdagi xato", async () => {
    const clock = { t: T0 };
    const resolveStream = signed(clock);
    const onError = vi.fn();
    const store = setup({ resolveStream, onError, now: () => clock.t });
    await store.getState().playQueue(tracks, 0);
    engine.events.onError('media error');
    expect(store.getState().error).toBe('media error');
    expect(resolveStream).toHaveBeenCalledTimes(1);
    await store.getState().play(); // xatodan keyin play — trek qayta yuklanadi (avvalgi xatti-harakat)
    expect(resolveStream).toHaveBeenCalledTimes(2);
    clock.t += 400_000;
    engine.events.onTime(30);
    engine.events.onError('MEDIA_ERR_NETWORK');
    await flushAll();
    expect(resolveStream).toHaveBeenCalledTimes(3);
    expect(engine.loadOpts.at(-1)).toMatchObject({ startAt: 30 });
  });

  it('qayta imzolash davomida boshqa trek tanlansa — eskisi yuklanmaydi', async () => {
    const clock = { t: T0 };
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let calls = 0;
    const store = setup({
      now: () => clock.t,
      resolveStream: async (t) => {
        calls++;
        if (calls === 2) await gate;
        return {
          url: `u:${t.title}:${calls}`,
          type: 'hls',
          quality: 'normal',
          expiresAt: new Date(clock.t + 300_000).toISOString(),
        };
      },
    });
    await store.getState().playQueue(tracks, 0);
    engine.events.onStreamExpired!();
    await store.getState().next();
    release();
    await flushAll();
    expect(engine.loaded.at(-1)).toBe('u:Trek 2:3');
    expect(store.getState().index).toBe(1);
  });
});

describe('bepul tarif: faqat aralash ijro (free_shuffle_only)', () => {
  it('albomda trek bosilsa — aralash rejim, tasodifiy trekdan; qidiruvda — tanlangan trek', async () => {
    const onPremiumRequired = vi.fn();
    const store = setup({ shuffleOnly: () => true, onPremiumRequired, random: () => 0.99 });
    await store.getState().playQueue(tracks, 1, 'album', 'alb-1');
    expect(store.getState().shuffle).toBe(true);
    expect(store.getState().queue[0]!.track.title).toBe('Trek 5');
    expect(store.getState().originalQueue).toHaveLength(5);

    const s2 = setup({ shuffleOnly: () => true, onPremiumRequired });
    await s2.getState().playQueue(tracks, 2, 'search');
    expect(s2.getState().shuffle).toBe(false);
    expect(engine.loaded.at(-1)).toBe('stream:Trek 3');
  });

  it('"Yoqqanlar" ham cheklanadi, aralashni o\'chirish — upsell', async () => {
    const onPremiumRequired = vi.fn();
    const store = setup({ shuffleOnly: () => true, onPremiumRequired, random: () => 0 });
    await store.getState().playQueue(tracks, 3, 'library', 'liked');
    expect(store.getState().shuffle).toBe(true);
    store.getState().toggleShuffle();
    expect(onPremiumRequired).toHaveBeenCalledWith('shuffle');
    expect(store.getState().shuffle).toBe(true);
  });

  it('"bittasini takrorlash" bepul tarifda yo\'q: all → off + upsell; Premium — all → one', () => {
    const onPremiumRequired = vi.fn();
    const store = setup({ shuffleOnly: () => true, onPremiumRequired });
    store.getState().cycleRepeat();
    expect(store.getState().repeat).toBe('all');
    store.getState().cycleRepeat();
    expect(store.getState().repeat).toBe('off');
    expect(onPremiumRequired).toHaveBeenCalledWith('repeat');
    const premium = setup({ shuffleOnly: () => false });
    premium.getState().cycleRepeat();
    premium.getState().cycleRepeat();
    expect(premium.getState().repeat).toBe('one');
  });

  it('Premium: albomda tanlangan trek ijro etiladi', async () => {
    const store = setup({ shuffleOnly: () => false });
    await store.getState().playQueue(tracks, 2, 'album', 'alb-1');
    expect(store.getState().shuffle).toBe(false);
    expect(engine.loaded.at(-1)).toBe('stream:Trek 3');
  });
});

describe('navbat oxirida "Keyingi" (takrorlash oʻchiq) — mobil bilan bir xil', () => {
  const album = [1, 2, 3].map((n) => track(n));
  it('pauza + joriy trek boshiga; navbat va trek oʻzgarmaydi, qayta yuklanmaydi', async () => {
    const store = setup();
    await store.getState().playQueue(album, 2, 'album', 'alb');
    engine.seek(120);
    const loads = engine.loaded.length;
    await store.getState().next();
    const s = store.getState();
    expect(s.index).toBe(2);
    expect(s.queue).toHaveLength(3);
    expect(s.isPlaying).toBe(false);
    expect(s.position).toBe(0);
    expect(engine.position).toBe(0);
    expect(engine.playing).toBe(false);
    expect(engine.loaded.length).toBe(loads);
  });

  it('bepul tarif: bosish mahalliy skip sifatida hisoblanadi, limit tugasa — skip limiti oynasi va ijro davom etadi', async () => {
    let t = 1_000_000;
    const onSkipLimit = vi.fn();
    const store = setup({ skipLimitPerHour: () => 2, onSkipLimit, now: () => t });
    await store.getState().playQueue(album, 0, 'album', 'alb');
    await store.getState().next(); // 1-skip (server ham hisoblaydi, mahalliy jurnalga yoziladi)
    await store.getState().next(); // 2-skip
    expect(store.getState().index).toBe(2);
    t += 60_000;
    await store.getState().play();
    await store.getState().next(); // navbat oxiri — limit tugagan
    expect(onSkipLimit).toHaveBeenCalledWith({ retryAfterSec: 3540, limit: 2 });
    expect(store.getState().isPlaying).toBe(true);
    t += 3_600_000;
    await store.getState().next(); // soat oʻtdi — yana mumkin
    expect(onSkipLimit).toHaveBeenCalledTimes(1);
    expect(store.getState().isPlaying).toBe(false);
  });

  it('Premium (limit null): limit tekshirilmaydi', async () => {
    const onSkipLimit = vi.fn();
    const store = setup({ skipLimitPerHour: () => null, onSkipLimit });
    await store.getState().playQueue(album, 2, 'album', 'alb');
    for (let i = 0; i < 5; i++) {
      await store.getState().play();
      await store.getState().next();
    }
    expect(onSkipLimit).not.toHaveBeenCalled();
    expect(store.getState().isPlaying).toBe(false);
  });
});
