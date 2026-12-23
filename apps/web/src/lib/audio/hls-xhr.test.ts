import { describe, expect, it } from 'vitest';
import { hlsXhrSetup, isHlsKeyUrl } from './hls-xhr';

describe('hlsXhrSetup', () => {
  const api = 'https://api.zornavo.com';
  it('kalit so\'rovi cookie bilan, CDN so\'rovlari cookie\'siz', () => {
    const setup = hlsXhrSetup(api);
    const key = { withCredentials: false } as XMLHttpRequest;
    setup(key, 'https://api.zornavo.com/media/keys/0b7c3f5e-1111-4a2b-9c3d-123456789abc');
    expect(key.withCredentials).toBe(true);
    const seg = { withCredentials: true } as XMLHttpRequest;
    setup(seg, 'https://cdn.zornavo.com/hls/a/x/normal/seg_00000.ts?sig=abc');
    expect(seg.withCredentials).toBe(false);
  });
  it('faqat API origin + /media/keys/ yo\'li', () => {
    expect(isHlsKeyUrl('https://evil.example/media/keys/1', api)).toBe(false);
    expect(isHlsKeyUrl('https://api.zornavo.com/tracks/1/stream', api)).toBe(false);
    expect(isHlsKeyUrl('http://localhost:4000/media/keys/1', 'http://localhost:4000/')).toBe(true);
    expect(isHlsKeyUrl('https://gw.example/api/media/keys/1', 'https://gw.example/api')).toBe(true);
    expect(isHlsKeyUrl('not a url', api)).toBe(false);
  });
});
