import {
  clientSearchResultSchema,
  createVideoAdSession,
  videoPlaybackSchema,
  type VideoAd,
} from '@zornavo/shared';
import { createApiClient } from '@/api/client';
import { MOCK_VIDEOS } from '@/api/mock/media';
import { createMockServer } from '@/api/mock/server';
import { createMemoryTokenStore } from '@/auth/tokenStore';
import { needsPreroll } from '@/components/media/usePlayback';
import en from '@/i18n/locales/en';
import ru from '@/i18n/locales/ru';
import uzCyrl from '@/i18n/locales/uz-Cyrl';
import uzLatn from '@/i18n/locales/uz-Latn';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

async function session() {
  const server = createMockServer();
  const client = createApiClient({
    transport: server.transport,
    tokenStore: createMemoryTokenStore(),
  });
  const login = await client.post<{
    tokens: { accessToken: string; refreshToken: string; expiresIn: number };
  }>('/auth/phone/verify', { phone: '+998901234567', code: '123456' });
  await client.setTokens(login.tokens);
  return client;
}

const ad = (o: Partial<VideoAd> = {}): VideoAd => ({
  token: 'tok-1234567890',
  creativeId: '00000000-0000-4000-9000-000000000004',
  campaignId: '00000000-0000-4000-9000-000000000010',
  format: 'video',
  placement: 'video_preroll',
  title: 'Brend',
  body: null,
  clickUrl: 'https://example.uz',
  mediaUrl: 'https://cdn.test/ads/master.m3u8',
  durationMs: 15_000,
  skippableAfterMs: 5_000,
  ...o,
});

describe('kliplar: pre-roll (W34)', () => {
  it('POST /videos/:id/play — HLS klipda reklama tavsifi, YouTube’da yo‘q; needsPreroll', async () => {
    const c = await session();
    const hls = MOCK_VIDEOS.find((v) => v.source === 'upload')!;
    const yt = MOCK_VIDEOS.find((v) => v.source === 'youtube')!;
    const p = videoPlaybackSchema.parse(await c.post(`/videos/${hls.id}/play`, {}));
    expect(p.kind).toBe('hls');
    expect(p.ad).toMatchObject({
      format: 'video',
      placement: 'video_preroll',
      skippableAfterMs: 5000,
    });
    expect(needsPreroll(p)).toBe(true);
    const y = videoPlaybackSchema.parse(await c.post(`/videos/${yt.id}/play`, {}));
    expect(y.ad).toBeNull();
    expect(needsPreroll(y)).toBe(false);
    // Eski javob (ad maydoni yo'q) — null, pre-roll yo'q.
    expect(
      needsPreroll(
        videoPlaybackSchema.parse({
          kind: 'hls',
          url: 'https://cdn.test/m.m3u8',
          expiresAt: 'x',
          adFree: false,
          backgroundPlay: false,
        }),
      ),
    ).toBe(false);
  });

  it('qidiruv: videos bo‘limi', async () => {
    const c = await session();
    const v = MOCK_VIDEOS[0]!;
    const r = clientSearchResultSchema.parse(
      await c.get(`/search?q=${encodeURIComponent(v.title.split(' ')[0]!)}`),
    );
    expect(r.videos.map((x) => x.id)).toContain(v.id);
    expect(clientSearchResultSchema.parse({ tracks: [], artists: [], albums: [] }).videos).toEqual(
      [],
    );
  });

  it('sessiya: impression boshlanganda bir marta, skip vaqtidan oldin rad, havola faqat http(s)', async () => {
    const api = {
      impression: jest.fn(async () => ({ recorded: true })),
      event: jest.fn(async () => ({ recorded: true })),
      click: jest.fn(async () => ({ recorded: true, clickUrl: null })),
    };
    const open = jest.fn();
    const s = createVideoAdSession(ad(), { api: () => api, openUrl: open });
    s.started();
    s.started();
    expect(api.impression).toHaveBeenCalledTimes(1);
    expect(s.skip(3_000)).toBe(false);
    expect(s.skip(5_100)).toBe(true);
    expect(api.event).toHaveBeenCalledWith({
      token: 'tok-1234567890',
      event: 'skip',
      viewedMs: 5_100,
    });
    await s.click();
    expect(open).toHaveBeenCalledWith('https://example.uz');
    const bad = createVideoAdSession(ad({ clickUrl: 'javascript:alert(1)' }), {
      api: () => api,
      openUrl: open,
    });
    open.mockClear();
    await bad.click();
    expect(open).not.toHaveBeenCalled();
    expect(bad.clickUrl).toBeNull();
  });

  it('tarjimalar: yangi kalitlar 4 tilda', () => {
    for (const l of [uzLatn, uzCyrl, ru, en]) {
      expect(l.search.videos).toBeTruthy();
      for (const k of [
        'videoRegion',
        'skipNow',
        'skipAd',
        'mute',
        'unmute',
        'removeVideoAds',
      ] as const)
        expect(l.ads[k]).toBeTruthy();
    }
  });
});
