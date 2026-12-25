import type { AdNextResult, ServedAd } from '@zornavo/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AudioEngineLike, EngineEvents } from '@/lib/audio/engine';
import { createPlayerStore } from '@/stores/player';
import type { AdsApi } from './ads-api';
import { createAdController } from './audio-ad';

class FakeEngine implements AudioEngineLike {
  events!: EngineEvents;
  loaded: string[] = [];
  stopped = 0;
  setListeners(e: EngineEvents) {
    this.events = e;
  }
  async load(stream: { url: string }) {
    this.loaded.push(stream.url);
  }
  async play() {
    this.events.onPlaying(true);
  }
  pause() {
    this.events.onPlaying(false);
  }
  seek() {}
  setVolume() {}
  stop() {
    this.stopped++;
  }
}

const audioAd = (over: Partial<ServedAd> = {}): ServedAd => ({
  token: 'tok-0123456789',
  creativeId: '00000000-0000-4000-8000-000000000001',
  campaignId: '00000000-0000-4000-8000-000000000002',
  format: 'audio',
  placement: 'between_tracks',
  title: 'Ad',
  body: null,
  clickUrl: 'https://example.com/landing',
  mediaUrl: 'https://cdn.example.com/ad.mp3',
  durationMs: 15_000,
  skippableAfterMs: 5_000,
  ...over,
});

function fakeApi(results: Partial<Record<string, AdNextResult>>) {
  const api = {
    entitlements: vi.fn(),
    next: vi.fn(async (p: string) => results[p] ?? { ad: null, reason: 'no_fill' as const }),
    impression: vi.fn(async () => ({ recorded: true })),
    click: vi.fn(async () => ({ recorded: true, clickUrl: 'https://example.com/landing' })),
  };
  return api as unknown as AdsApi & {
    next: typeof api.next;
    impression: typeof api.impression;
    click: typeof api.click;
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('audio reklama boshqaruvchisi', () => {
  it("to'liq ijro → completed impression, ko'rilgan vaqt bilan; hamroh banner ham qayd etiladi", async () => {
    let t = 1000;
    const engine = new FakeEngine();
    const companion = {
      ...audioAd({
        token: 'comp-0123456789',
        format: 'player_cover',
        placement: 'player_cover',
        mediaUrl: 'https://cdn.example.com/c.png',
      }),
    };
    const api = fakeApi({
      audio_skip: { ad: audioAd(), reason: null },
      player_cover: { ad: companion, reason: null },
    });
    const onStart = vi.fn();
    const c = createAdController({ api: () => api, engine: () => engine, now: () => t, onStart });
    const p = c.playAudioAd();
    await flush();
    await flush();
    expect(onStart).toHaveBeenCalled();
    expect(engine.loaded).toEqual(['https://cdn.example.com/ad.mp3']);
    expect(c.store.getState().ad?.token).toBe('tok-0123456789');
    expect(c.store.getState().companion?.token).toBe('comp-0123456789');
    t += 15_000;
    engine.events.onEnded();
    await p;
    expect(c.store.getState().ad).toBeNull();
    expect(api.impression).toHaveBeenCalledWith({
      token: 'tok-0123456789',
      viewedMs: 15_000,
      completed: true,
      skipped: false,
    });
    expect(api.impression).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'comp-0123456789', completed: true }),
    );
    expect(engine.stopped).toBe(1);
  });

  it("o'tkazish faqat skippableAfterMs dan keyin; bekor qilish → skipped impression", async () => {
    const engine = new FakeEngine();
    const api = fakeApi({ audio_skip: { ad: audioAd(), reason: null } });
    const c = createAdController({ api: () => api, engine: () => engine });
    const p = c.playAudioAd();
    await flush();
    engine.events.onTime(2);
    expect(c.canSkip()).toBe(false);
    c.skip();
    engine.events.onTime(6);
    expect(c.canSkip()).toBe(true);
    c.skip();
    await p;
    expect(api.impression).toHaveBeenCalledWith(
      expect.objectContaining({ completed: false, skipped: true }),
    );
  });

  it("reklama yo'q (premium / ads_disabled / no_fill) yoki audio fayl yo'q — darhol hal bo'ladi, impression yo'q", async () => {
    for (const r of [
      { ad: null, reason: 'premium' as const },
      { ad: null, reason: 'ads_disabled' as const },
      { ad: audioAd({ mediaUrl: null }), reason: null },
    ]) {
      const engine = new FakeEngine();
      const api = fakeApi({ audio_skip: r });
      const c = createAdController({ api: () => api, engine: () => engine });
      await c.playAudioAd();
      expect(engine.loaded).toEqual([]);
      expect(api.impression).not.toHaveBeenCalled();
    }
  });

  it('bosish: qayd etiladi va faqat http(s) havola ochiladi', async () => {
    const opened: string[] = [];
    const api = fakeApi({});
    const c = createAdController({
      api: () => api,
      engine: () => new FakeEngine(),
      openUrl: (u) => opened.push(u),
    });
    await c.click(audioAd());
    expect(api.click).toHaveBeenCalledWith('tok-0123456789');
    expect(opened).toEqual(['https://example.com/landing']);
    api.click.mockResolvedValueOnce({ recorded: true, clickUrl: 'javascript:alert(1)' });
    await c.click(audioAd());
    expect(opened).toHaveLength(1);
  });

  it('banner impression bir marta yuboriladi', async () => {
    const api = fakeApi({});
    const c = createAdController({ api: () => api, engine: () => new FakeEngine() });
    const b = audioAd({ token: 'banner-0123456789', format: 'banner' });
    await c.trackView(b, 1000);
    await c.trackView(b, 1000);
    expect(api.impression).toHaveBeenCalledTimes(1);
  });
});

describe('pleyer + reklama', () => {
  const tr = (n: number) => ({
    id: `00000000-0000-4000-8000-00000000000${n}`,
    title: `T${n}`,
    durationSec: 100,
    explicit: false,
    coverUrl: null,
    artists: [],
    album: null,
    playCount: 0,
  });

  it("adDue bo'lsa trekdan oldin reklama, tugagach trek avtomatik boshlanadi; adDue yo'q — reklama yo'q", async () => {
    const engine = new FakeEngine();
    const order: string[] = [];
    let release!: () => void;
    const store = createPlayerStore({
      engine: {
        ...engine,
        setListeners: (e) => engine.setListeners(e),
        load: async (s) => void order.push(`track:${s.url}`),
        play: async () => undefined,
        pause: () => undefined,
        seek: () => undefined,
        setVolume: () => undefined,
        stop: () => undefined,
      },
      resolveStream: async (t) => ({
        url: t.id.slice(-1),
        type: 'hls',
        quality: 'normal',
        expiresAt: null,
        adDue: t.id.endsWith('2'),
      }),
      canPlay: () => true,
      onAuthRequired: () => undefined,
      playAd: () => {
        order.push('ad');
        return new Promise<void>((r) => (release = r));
      },
      cancelAd: () => order.push('cancel'),
    });
    await store.getState().playQueue([tr(1), tr(2)], 0);
    expect(order).toEqual(['cancel', 'track:1']);
    const p = store.getState().next();
    await flush();
    expect(order.slice(2)).toEqual(['cancel', 'ad']);
    release();
    await p;
    expect(order.slice(4)).toEqual(['track:2']);
  });
});
