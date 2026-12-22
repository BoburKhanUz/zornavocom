import { notificationTarget, type NotificationTarget } from '@zornavo/shared';

/**
 * Bildirishnoma nishoni → mobil harakat:
 * - `route` — expo-router ichki yo'li (trek/albom/artist/pleylist, obuna, qurilmalar);
 * - `legal` — huquqiy hujjat (web sahifasi brauzerda — `openLegalPage`);
 * - `external` — faqat https (admin kampaniyasi), tizim brauzerida;
 * - null — ilovada sahifasi yo'q (video, qo'llab-quvvatlash) — faqat o'qilgan qilinadi.
 */
export type MobileAction = { kind: 'route'; path: string } | { kind: 'legal'; slug: string } | { kind: 'external'; url: string };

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
    case 'url':
      return /^https:\/\//i.test(t.url) ? { kind: 'external', url: t.url } : null;
    default:
      return null;
  }
}

export const notificationAction = (n: Parameters<typeof notificationTarget>[0]) => mobileAction(notificationTarget(n));
