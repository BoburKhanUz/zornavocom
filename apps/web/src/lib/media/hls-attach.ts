import type Hls from 'hls.js';
import { hlsXhrSetup } from '@/lib/audio/hls-xhr';

/** HLS manzilmi (`.m3u8`, so'rov parametrlari bilan ham). Aks holda progressive (mp4) — `<video src>`. */
export const isHlsUrl = (url: string) => /\.m3u8(\?|#|$)/i.test(url);

/**
 * `<video>` ga manba ulash: Safari — native HLS, boshqalar — hls.js (dinamik import), mp4 — to'g'ridan-to'g'ri.
 * Qaytaradi: tozalash funksiyasi. Tiklanmaydigan xato `onFatal` orqali.
 */
export function attachVideoSource(
  el: HTMLVideoElement,
  url: string,
  opts: { onFatal: () => void; autoplay?: boolean },
): () => void {
  let hls: Hls | null = null;
  let cancelled = false;
  const play = () => {
    if (opts.autoplay !== false) el.play().catch(() => undefined);
  };
  void (async () => {
    if (!isHlsUrl(url) || el.canPlayType('application/vnd.apple.mpegurl')) {
      el.src = url;
      return play();
    }
    const { default: HlsCtor } = await import('hls.js');
    if (cancelled) return;
    if (!HlsCtor.isSupported()) return opts.onFatal();
    hls = new HlsCtor({
      enableWorker: true,
      capLevelToPlayerSize: true,
      // CDN so'rovlari cookie'siz, AES kalit so'rovi (API) — sessiya cookie'si bilan.
      xhrSetup: hlsXhrSetup(),
    });
    hls.on(HlsCtor.Events.ERROR, (_e, data) => {
      if (!data.fatal) return;
      if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) hls?.recoverMediaError();
      else opts.onFatal();
    });
    hls.loadSource(url);
    hls.attachMedia(el);
    play();
  })();
  return () => {
    cancelled = true;
    hls?.destroy();
  };
}
