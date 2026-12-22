import { notificationTarget, type NotificationTarget } from '@zornavo/shared';

/** Web marshruti: ichki yo'l yoki tashqi (https) havola. Sahifasi yo'q nishon — null (faqat o'qilgan qilinadi). */
export type WebLink = { href: string; external: boolean };

export function webHref(t: NotificationTarget | null): WebLink | null {
  if (!t) return null;
  switch (t.kind) {
    case 'track':
    case 'album':
    case 'artist':
    case 'playlist':
      return { href: `/${t.kind}/${encodeURIComponent(t.id)}`, external: false };
    case 'legal':
      return { href: `/${t.slug}`, external: false };
    case 'subscription':
      return { href: '/account/subscription', external: false };
    case 'privacy':
    case 'security':
      return { href: '/settings', external: false };
    case 'url':
      return { href: t.url, external: true };
    default:
      return null;
  }
}

export const notificationHref = (n: Parameters<typeof notificationTarget>[0]) => webHref(notificationTarget(n));
