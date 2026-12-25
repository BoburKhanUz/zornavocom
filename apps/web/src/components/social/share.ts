'use client';

import { SHAREABLE_TYPES, type ShareableType } from '@zornavo/shared';
import { api } from '@/lib/api';
import { canonicalShareUrl, type ShareTarget } from '@/lib/share-url';
import { isAuthed } from '@/stores/auth';
import { toast } from '@/stores/toast';

const isShareable = (t: ShareTarget['type']): t is ShareableType =>
  (SHAREABLE_TYPES as readonly string[]).includes(t);

/**
 * Ulashish: qurilmada tizim oynasi (Web Share API, sensorli ekran) bo'lsa — u, aks holda havola nusxalanadi.
 * Kirgan foydalanuvchi uchun ommaviy obyektlarga API qisqa havolasi (`/s/<code>`, ulashish statistikasi) olinadi;
 * xato bo'lsa — kanonik havola. Yopiq pleylist uchun `shareToken` bilan havola (qisqa havola emas).
 */
export async function shareTarget(
  target: ShareTarget,
  messages: { copied: string; failed: string },
  opts: { shareToken?: string | null } = {},
): Promise<void> {
  let url = canonicalShareUrl(location.origin, target, opts.shareToken);
  const native = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
  if (!opts.shareToken && isShareable(target.type) && isAuthed()) {
    try {
      url = (await api.social.createShare(target.type, target.id, native ? 'native' : 'copy_link'))
        .url;
    } catch {
      /* kanonik havola bilan davom etamiz */
    }
  }
  try {
    if (native) await navigator.share({ title: target.title, url });
    else {
      await navigator.clipboard.writeText(url);
      toast({ message: messages.copied });
    }
  } catch (e) {
    if ((e as { name?: string })?.name !== 'AbortError')
      toast({ message: messages.failed, tone: 'error' });
  }
}
