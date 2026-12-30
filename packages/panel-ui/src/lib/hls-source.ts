/**
 * `<audio>` manbasini ulash: oddiy fayl — to'g'ridan-to'g'ri; HLS (`.m3u8`) — hls.js orqali (Chrome/Firefox
 * HLS'ni o'zi o'ynamaydi), aks holda brauzerning o'z HLS'i (Safari). Moderatsiya oldindan tinglashi shifrlangan
 * HLS bo'lgani uchun AES kalit so'rovi (`/media/keys/...`) cookie bilan yuboriladi; CDN so'rovlari — cookie'siz.
 */
export function isHlsUrl(src: string): boolean {
  try {
    return new URL(src, 'http://local').pathname.toLowerCase().endsWith('.m3u8');
  } catch {
    return false;
  }
}

/** Kalit so'rovlari API'ga (sessiya cookie kerak); segmentlar va playlistlar CDN'dan (`*` CORS, cookie'siz). */
export function isKeyRequest(url: string): boolean {
  try {
    return /\/media\/keys\/[^/]+$/.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

export interface HlsLike {
  loadSource(src: string): void;
  attachMedia(media: HTMLMediaElement): void;
  destroy(): void;
  on?(event: 'hlsError', cb: (e: unknown, data: { fatal: boolean }) => void): void;
}
export interface HlsModule {
  isSupported(): boolean;
  new (config: { xhrSetup?: (xhr: XMLHttpRequest, url: string) => void }): HlsLike;
}

/** Manbani ulaydi va tozalash funksiyasini qaytaradi. `load` — testlarda hls.js o'rnini bosish uchun. */
export async function attachAudioSource(
  audio: HTMLMediaElement,
  src: string,
  load: () => Promise<HlsModule> = loadHls,
  /** Tiklanmaydigan HLS xatosi (muddati o'tgan havola, tarmoq, buzuq fayl). */
  onFatal?: () => void,
): Promise<() => void> {
  if (!isHlsUrl(src)) {
    audio.src = src;
    return () => undefined;
  }
  const Hls = await load().catch(() => null);
  if (Hls?.isSupported()) {
    const hls = new Hls({
      xhrSetup: (xhr, url) => {
        xhr.withCredentials = isKeyRequest(url);
      },
    });
    if (onFatal)
      hls.on?.('hlsError', (_e, d) => {
        if (d.fatal) onFatal();
      });
    hls.loadSource(src);
    hls.attachMedia(audio);
    return () => hls.destroy();
  }
  audio.src = src; // Safari / iOS: o'z HLS'i
  return () => undefined;
}

async function loadHls(): Promise<HlsModule> {
  const m = await import('hls.js');
  return m.default as unknown as HlsModule;
}
