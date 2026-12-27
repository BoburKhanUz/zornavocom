/**
 * I-7 (ACCEPTANCE-REPORT): imzolangan havolani ochish. Popup bloklanmasligi uchun oyna bosish paytida ochiladi; havola
 * `inline` bo'lsa (PDF/rasm) oyna unga yo'naltiriladi, `attachment` bo'lsa oyna yopiladi va fayl joriy sahifadan
 * yuklab olinadi — avval bo'sh `about:blank` oyna qolib ketardi.
 */
import type { SignedUrl } from './api-ext/gaps';

export interface OpenDeps {
  open: (url: string, target: string, features?: string) => Window | null;
  download: (url: string) => void;
}

const browserDeps = (): OpenDeps => ({
  open: (url, target, features) => window.open(url, target, features),
  download: (url) => {
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noopener noreferrer';
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
  },
});

export async function openSignedUrl(
  fetchUrl: () => Promise<SignedUrl>,
  deps: OpenDeps = browserDeps(),
): Promise<void> {
  const w = deps.open('about:blank', '_blank');
  try {
    const r = await fetchUrl();
    if (r.disposition === 'attachment') {
      w?.close();
      deps.download(r.url);
      return;
    }
    if (w) {
      w.opener = null;
      w.location.href = r.url;
    } else deps.open(r.url, '_blank', 'noopener,noreferrer');
  } catch (e) {
    w?.close();
    throw e;
  }
}
