import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpApi } from './http';
import { createMockApi } from './mock';

type Call = { url: string; init: RequestInit };
const id = '01a2a0e9-b3dc-7d83-a356-f25f4eb16cdd';

function stubFetch(body: unknown, calls: Call[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
}

describe('kliplar va ringtonlar — HTTP kelishuvi', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ijro: YouTube javobi sxema bo‘yicha o‘qiladi', async () => {
    const calls: Call[] = [];
    stubFetch(
      {
        kind: 'youtube',
        youtubeVideoId: 'dQw4w9WgXcQ',
        embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
        adFree: false,
        backgroundPlay: false,
      },
      calls,
    );
    const p = await createHttpApi('https://api.test').videos.play(id);
    expect(calls[0]!.url).toBe(`https://api.test/videos/${id}/play`);
    expect(calls[0]!.init.method).toBe('POST'); // har ijro pre-roll chastotasiga kiradi
    expect(p.kind).toBe('youtube');
    expect(p.ad).toBeNull(); // eski javob (ad yo'q) — null
  });

  it('ijro: HLS + pre-roll reklama tavsifi o‘qiladi', async () => {
    const calls: Call[] = [];
    const ad = {
      token: 'tok-1234567890',
      creativeId: '00000000-0000-4000-9000-000000000004',
      campaignId: '00000000-0000-4000-9000-000000000010',
      format: 'video',
      placement: 'video_preroll',
      title: 'Brend',
      body: null,
      clickUrl: 'https://example.uz',
      mediaUrl: 'https://cdn.test/ads/master.m3u8?sig=1',
      durationMs: 15000,
      skippableAfterMs: 5000,
    };
    stubFetch(
      {
        kind: 'hls',
        url: 'https://cdn.test/v/master.m3u8',
        expiresAt: '2026-12-24T00:00:00Z',
        adFree: false,
        backgroundPlay: false,
        ad,
      },
      calls,
    );
    const p = await createHttpApi('https://api.test').videos.play(id);
    expect(p.kind === 'hls' && p.ad).toEqual(ad);
  });

  it('qidiruv: videos bo‘limi (eski javobda yo‘q — bo‘sh)', async () => {
    const calls: Call[] = [];
    stubFetch({ tracks: [], artists: [], albums: [], playlists: [] }, calls);
    expect((await createHttpApi('https://api.test').search('klip')).videos).toEqual([]);
  });

  it('ko‘rish: POST /videos/:id/views butun soniya bilan', async () => {
    const calls: Call[] = [];
    stubFetch({ counted: true }, calls);
    await createHttpApi('https://api.test').videos.reportView(id, 31.7);
    expect(calls[0]!.init.method).toBe('POST');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ watchedSec: 32 });
  });

  it('rington: POST /ringtones/:id/download { format }', async () => {
    const calls: Call[] = [];
    const quota = { unlimited: false, limit: 3, used: 1, remaining: 2, periodDays: 30 };
    stubFetch(
      {
        url: 'https://cdn.test/r.m4r?sig=1',
        format: 'm4r',
        mimeType: 'audio/mp4',
        fileName: 'R.m4r',
        expiresAt: '2026-12-24T00:00:00Z',
        quota,
      },
      calls,
    );
    const r = await createHttpApi('https://api.test').ringtones.download(id, 'm4r');
    expect(calls[0]!.url).toBe(`https://api.test/ringtones/${id}/download`);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ format: 'm4r' });
    expect(r.quota).toEqual(quota);
  });
});

describe('kliplar va ringtonlar — mock rejim', () => {
  it('ro‘yxat, sahifa, trek kliplari; ijro va yuklab olish uchun kirish kerak', async () => {
    localStorage.clear();
    const api = createMockApi({ latencyMs: 0 });
    const list = await api.videos.list({ limit: 3 });
    expect(list.items).toHaveLength(3);
    expect(list.total).toBeGreaterThan(3);
    const detail = await api.videos.get(list.items[0]!.id);
    expect(detail.track).not.toBeNull();
    expect((await api.videos.forTrack(detail.trackId!)).map((v) => v.id)).toContain(detail.id);
    await expect(api.videos.play(detail.id)).rejects.toMatchObject({ statusCode: 401 });
    const rts = await api.ringtones.forTrack(detail.trackId!);
    expect(rts.length).toBeGreaterThan(0);
    await expect(api.ringtones.download(rts[0]!.id, 'mp3')).rejects.toMatchObject({
      statusCode: 401,
    });
  });
});

describe('kliplar — mock rejim: pre-roll va qidiruv (W34)', () => {
  it('bepul foydalanuvchi: HLS klipda reklama, YouTube’da yo‘q; reklama o‘chirilsa yo‘q; qidiruvda kliplar', async () => {
    localStorage.clear();
    const api = createMockApi({ latencyMs: 0 });
    await api.auth.emailLogin({ email: 'demo@zornavo.uz', password: 'password123' });
    const list = (await api.videos.list({ limit: 20 })).items;
    const hls = list.find((v) => v.source === 'upload')!;
    const yt = list.find((v) => v.source === 'youtube')!;
    const p = await api.videos.play(hls.id);
    expect(p.kind).toBe('hls');
    expect(p.ad).toMatchObject({
      format: 'video',
      placement: 'video_preroll',
      skippableAfterMs: 5000,
    });
    expect((await api.videos.play(yt.id)).ad).toBeNull();
    localStorage.setItem('zv-ads-mock', JSON.stringify({ adsEnabled: false }));
    expect((await api.videos.play(hls.id)).ad).toBeNull();
    const s = await api.search(hls.title.split(' ')[0]!, { limit: 10 });
    expect(s.videos.map((v) => v.id)).toContain(hls.id);
  });
});
