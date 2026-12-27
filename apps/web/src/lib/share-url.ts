import type { ShareableType } from '@zornavo/shared';

/** Ulashiladigan obyekt turlari: API qisqa havola beradigan 4 tur + ommaviy profil (kanonik havola). */
export type ShareTarget = { type: ShareableType | 'user'; id: string; title: string };

/** Kanonik ommaviy havola (`/track/<id>`, `/user/<id>` …). Yopiq pleylist — havola tokeni bilan. */
export function canonicalShareUrl(
  origin: string,
  target: ShareTarget,
  shareToken?: string | null,
): string {
  const base = origin.replace(/\/+$/, '');
  if (target.type === 'playlist' && shareToken)
    return `${base}/playlist/shared/${encodeURIComponent(shareToken)}`;
  return `${base}/${target.type}/${encodeURIComponent(target.id)}`;
}
