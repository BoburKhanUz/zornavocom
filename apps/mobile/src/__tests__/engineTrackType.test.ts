/** Android pleyeri turini o'zi aniqlamaydi: HLS havolasi `type: 'hls'` bilan ketmasa qo'shiq ijro etilmaydi. */
import { rememberKeyToken } from '@/lib/streamKeyTokens';
import { toRntp } from '@/player/engine.native';

const track = (url: string) => ({
  id: 'trek-1:0',
  url,
  title: 'T',
  artist: 'A',
  duration: 100,
});

describe('RNTP trek turi', () => {
  it('imzolangan HLS havolasi `hls` turi va kalit sarlavhalari bilan ketadi', () => {
    rememberKeyToken(
      'trek-1',
      { token: 'tok', expiresAt: new Date(Date.now() + 60_000).toISOString() },
      'qurilma-0001',
    );
    const t = toRntp(
      track('https://cdn.zornavo.com/hls/a/normal/index.m3u8?exp=1&p=%2Fhls%2F&sig=x'),
    );
    expect(t.type).toBe('hls');
    expect(t.headers).toEqual({ 'x-zn-key-token': 'tok', 'X-Device-Id': 'qurilma-0001' });
  });

  it('oddiy fayllar (reklama mp3, offline nusxa) turi berilmaydi', () => {
    for (const url of [
      'https://cdn.zornavo.com/ads/1.mp3',
      'file:///data/cache/x.m4a',
      'https://cdn.zornavo.com/a.mp3?ref=x.m3u8.mp3',
    ])
      expect(toRntp(track(url)).type).toBeUndefined();
  });
});
