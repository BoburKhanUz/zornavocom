import { notificationTarget, type NotificationTarget } from '@zornavo/shared';
import { validateDeepLink } from '@/lib/deeplink';

/**
 * Bildirishnoma nishoni → mobil harakat:
 * - `route` — expo-router ichki yo'li (trek/albom/artist/pleylist, obuna, qurilmalar);
 * - `legal` — huquqiy hujjat (web sahifasi brauzerda — `openLegalPage`);
 * - `external` — faqat https (admin kampaniyasi), tizim brauzerida;
 * - null — ilovada sahifasi yo'q (video, qo'llab-quvvatlash) — faqat o'qilgan qilinadi.
 */
export type MobileAction =
  | { kind: 'route'; path: string }
  | { kind: 'legal'; slug: string }
  | { kind: 'external'; url: string };

export function mobileAction(t: NotificationTarget | null): MobileAction | null {
  if (!t) return null;
  switch (t.kind) {
    case 'track':
    case 'album':
    case 'artist':
    case 'playlist':
      return { kind: 'route', path: `/${t.kind}/${t.id}` };
    case 'legal':
      return { kind: 'legal', slug: t.slug };
    case 'subscription':
      return { kind: 'route', path: '/premium/subscription' };
    case 'security':
      return { kind: 'route', path: '/sessions' };
    case 'privacy':
      return { kind: 'route', path: '/profile' };
    case 'url': {
      if (!/^https:\/\//i.test(t.url)) return null;
      // W35: zornavo.com havolasi (ulashilgan pleylist, qisqa havola, profil, ...) — ilova ichida, brauzerda emas.
      const inApp = validateDeepLink(t.url);
      return inApp ? { kind: 'route', path: inApp } : { kind: 'external', url: t.url };
    }
    default:
      return null;
  }
}

export const notificationAction = (
  n: Parameters<typeof notificationTarget>[0],
): MobileAction | null => {
  const t = notificationTarget(n);
  const a = mobileAction(t);
  // Izohga javob — trek ekranida izohlar yorlig'i ochiladi.
  return a?.kind === 'route' && n.type === 'comment_reply' && t?.kind === 'track'
    ? { ...a, path: `${a.path}?comments=1` }
    : a;
};
