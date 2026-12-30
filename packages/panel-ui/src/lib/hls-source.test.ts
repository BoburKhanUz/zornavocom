import { describe, expect, it, vi } from 'vitest';
import { attachAudioSource, isHlsUrl, isKeyRequest, type HlsModule } from './hls-source';

describe('hls-source', () => {
  it('m3u8 manbani aniqlaydi (imzoli query bilan ham)', () => {
    expect(
      isHlsUrl('http://cdn.test/zornavo-media/hls/a/x/normal/index.m3u8?X-Amz-Signature=abc'),
    ).toBe(true);
    expect(isHlsUrl('blob:http://localhost/123')).toBe(false);
    expect(isHlsUrl('https://cdn.test/a.mp3')).toBe(false);
  });

  it("faqat kalit so'rovlari cookie bilan", () => {
    expect(
      isKeyRequest('http://localhost:57671/media/keys/cad696eb-c6ca-4f50-a1eb-37b6fa0636d6'),
    ).toBe(true);
    expect(isKeyRequest('https://api.zornavo.com/v1/media/keys/abc')).toBe(true);
    expect(isKeyRequest('http://cdn.test/zornavo-media/hls/a/x/normal/seg_00000.ts')).toBe(false);
  });

  it('Chrome/Firefox: m3u8 hls.js orqali (kalitga withCredentials), oddiy fayl — to‘g‘ridan-to‘g‘ri', async () => {
    const calls: string[] = [];
    let setup: ((xhr: XMLHttpRequest, url: string) => void) | undefined;
    class FakeHls {
      static isSupported() {
        return true;
      }
      constructor(cfg: { xhrSetup?: (xhr: XMLHttpRequest, url: string) => void }) {
        setup = cfg.xhrSetup;
      }
      loadSource(s: string) {
        calls.push('load ' + s);
      }
      attachMedia() {
        calls.push('attach');
      }
      destroy() {
        calls.push('destroy');
      }
    }
    const audio = { src: '' } as HTMLMediaElement;
    const m3u8 = 'http://cdn.test/hls/a/normal/index.m3u8';
    const cleanup = await attachAudioSource(
      audio,
      m3u8,
      async () => FakeHls as unknown as HlsModule,
    );
    expect(calls).toEqual(['load ' + m3u8, 'attach']);
    expect(audio.src).toBe('');
    const xhr = { withCredentials: false } as XMLHttpRequest;
    setup!(xhr, 'http://localhost:57671/media/keys/k1');
    expect(xhr.withCredentials).toBe(true);
    setup!(xhr, 'http://cdn.test/hls/a/normal/seg_00000.ts');
    expect(xhr.withCredentials).toBe(false);
    cleanup();
    expect(calls).toContain('destroy');

    const load = vi.fn();
    await attachAudioSource(audio, 'blob:http://localhost/1', load);
    expect(audio.src).toBe('blob:http://localhost/1');
    expect(load).not.toHaveBeenCalled();
  });

  it('faqat tiklanmaydigan HLS xatosi xabar qilinadi', async () => {
    let emit: (e: unknown, d: { fatal: boolean }) => void = () => undefined;
    class FakeHls {
      static isSupported() {
        return true;
      }
      on(_n: string, cb: typeof emit) {
        emit = cb;
      }
      loadSource() {}
      attachMedia() {}
      destroy() {}
    }
    const onFatal = vi.fn();
    await attachAudioSource(
      { src: '' } as HTMLMediaElement,
      'http://cdn.test/i.m3u8',
      async () => FakeHls as unknown as HlsModule,
      onFatal,
    );
    emit(null, { fatal: false });
    expect(onFatal).not.toHaveBeenCalled();
    emit(null, { fatal: true });
    expect(onFatal).toHaveBeenCalledTimes(1);
  });

  it("hls.js qo'llamasa (Safari) — brauzerning o'z HLS'i", async () => {
    const audio = { src: '' } as HTMLMediaElement;
    const NoHls = { isSupported: () => false } as unknown as HlsModule;
    await attachAudioSource(audio, 'http://cdn.test/i.m3u8', async () => NoHls);
    expect(audio.src).toBe('http://cdn.test/i.m3u8');
  });
});
