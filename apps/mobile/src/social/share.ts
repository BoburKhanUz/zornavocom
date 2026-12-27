import { SHAREABLE_TYPES, type ShareableType } from '@zornavo/shared';
import { Share } from 'react-native';
import { useAuth } from '@/stores/auth';
import { socialApi } from './api';

export const SHARE_ORIGIN = 'https://zornavo.com';
export type ShareKind = ShareableType | 'user' | 'collection';

const isShareable = (t: ShareKind): t is ShareableType =>
  (SHAREABLE_TYPES as readonly string[]).includes(t);

/** Kanonik ommaviy havola (universal link); yopiq pleylist — tokenli havola. */
export function canonicalShareUrl(type: ShareKind, id: string, shareToken?: string | null): string {
  if (type === 'playlist' && shareToken)
    return `${SHARE_ORIGIN}/playlist/shared/${encodeURIComponent(shareToken)}`;
  return `${SHARE_ORIGIN}/${type}/${encodeURIComponent(id)}`;
}

/**
 * Tizim ulashish oynasi (Share API). Kirgan foydalanuvchi uchun ommaviy obyektlarga API qisqa havolasi
 * (`/s/<code>`, ulashish statistikasi) olinadi; xato bo'lsa — kanonik havola.
 */
export async function shareTarget(
  type: ShareKind,
  id: string,
  title: string,
  opts: { shareToken?: string | null } = {},
): Promise<void> {
  let url = canonicalShareUrl(type, id, opts.shareToken);
  if (!opts.shareToken && isShareable(type) && useAuth.getState().status === 'authed') {
    try {
      url = (await socialApi.createShare(type, id, 'native')).url;
    } catch {
      /* kanonik havola bilan davom etamiz */
    }
  }
  await Share.share({ message: `${title}\n${url}`, url, title }).catch(() => undefined);
}
