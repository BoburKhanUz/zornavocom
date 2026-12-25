import { STREAM_KEY_TOKEN_HEADER } from '@zornavo/shared';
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
    return (
      u.origin === api.origin &&
      u.pathname.startsWith(`${api.pathname.replace(/\/$/, '')}/media/keys/`)
    );
  } catch {
    return false;
  }
}

/**
 * `keyToken` — erta tinglash (premyeradan oldin) treklari uchun qisqa muddatli kalit tokeni (stream grant'dan).
 * Faqat API kalit so'roviga `x-zn-key-token` sarlavhasi qo'shiladi (CDN'ga hech qachon). Sarlavha qo'yish uchun
 * so'rov shu yerda ochiladi (hls.js `readyState === 0` bo'lsa o'zi ochmaydi).
 */
export function hlsXhrSetup(
  apiUrl: string = getRuntimeConfig().apiUrl,
  keyToken?: () => string | null | undefined,
): (xhr: XMLHttpRequest, url: string) => void {
  return (xhr, url) => {
    const isKey = isHlsKeyUrl(url, apiUrl);
    const token = isKey ? keyToken?.() : null;
    if (token) {
      if (!xhr.readyState) xhr.open('GET', url, true);
      xhr.setRequestHeader(STREAM_KEY_TOKEN_HEADER, token);
    }
    xhr.withCredentials = isKey;
  };
}
