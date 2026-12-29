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
      return { href: '/settings/privacy', external: false };
    case 'security':
      return { href: '/settings/security', external: false };
    case 'url':
      return { href: t.url, external: true };
    default:
      return null;
  }
}

export const notificationHref = (n: Parameters<typeof notificationTarget>[0]) => {
  const t = notificationTarget(n);
  const link = webHref(t);
  // Izohga javob — trek sahifasida izohlar yorlig'i ochiladi.
  return link && n.type === 'comment_reply' && t?.kind === 'track'
    ? { ...link, href: `${link.href}#comments` }
    : link;
};
