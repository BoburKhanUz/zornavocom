import { getRuntimeConfig } from '../runtime-config';

/**
 * hls.js `xhrSetup`: CDN (playlist, segmentlar) so'rovlari cookie'siz (`withCredentials=false` — CDN `*` CORS),
 * lekin AES-128 kalit so'rovi (`<API>/media/keys/:id`) — sessiya cookie'si bilan: API kalitni faqat kirgan
 * foydalanuvchiga beradi. Avval hamma so'rov cookie'siz edi → kalit 401 → web'da shifrlangan HLS ijro etilmasdi.
 */
export function isHlsKeyUrl(url: string, apiUrl: string): boolean {
  try {
    const u = new URL(url);
    const api = new URL(apiUrl);
    return u.origin === api.origin && u.pathname.startsWith(`${api.pathname.replace(/\/$/, '')}/media/keys/`);
  } catch {
    return false;
  }
}

export function hlsXhrSetup(apiUrl: string = getRuntimeConfig().apiUrl): (xhr: XMLHttpRequest, url: string) => void {
  return (xhr, url) => {
    xhr.withCredentials = isHlsKeyUrl(url, apiUrl);
  };
}
