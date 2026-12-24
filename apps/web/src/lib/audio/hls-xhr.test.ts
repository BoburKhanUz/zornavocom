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

describe('hlsXhrSetup — erta tinglash kalit tokeni', () => {
  const api = 'https://api.zornavo.com';
  const fakeXhr = () => {
    const headers: Record<string, string> = {};
    const opened: string[] = [];
    const xhr = {
      readyState: 0,
      withCredentials: false,
      open: (_m: string, url: string) => {
        opened.push(url);
        xhr.readyState = 1;
      },
      setRequestHeader: (k: string, v: string) => {
        headers[k] = v;
      },
    };
    return { xhr: xhr as unknown as XMLHttpRequest, headers, opened };
  };
  it('token faqat API kalit so\'roviga qo\'shiladi, CDN\'ga hech qachon', () => {
    const setup = hlsXhrSetup(api, () => 'tok-123');
    const key = fakeXhr();
    setup(key.xhr, 'https://api.zornavo.com/media/keys/0b7c3f5e-1111-4a2b-9c3d-123456789abc');
    expect(key.headers['x-zn-key-token']).toBe('tok-123');
    expect(key.opened).toHaveLength(1);
    const seg = fakeXhr();
    setup(seg.xhr, 'https://cdn.zornavo.com/hls/a/x/normal/seg_00000.ts?sig=abc');
    expect(seg.headers).toEqual({});
    expect(seg.opened).toHaveLength(0);
  });
  it('token bo\'lmasa — sarlavha yo\'q', () => {
    const key = fakeXhr();
    hlsXhrSetup(api, () => null)(key.xhr, 'https://api.zornavo.com/media/keys/1');
    expect(key.headers).toEqual({});
  });
});
