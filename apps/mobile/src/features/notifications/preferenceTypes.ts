import { NOTIFICATION_TYPES, type NotificationType, type Role } from '@zornavo/shared';

/** `system` turi o'chirilmaydi (API `NOTIFICATION_TYPE_LOCKED`) — alohida qulflangan qator. */
export const EDITABLE_NOTIFICATION_TYPES = NOTIFICATION_TYPES.filter(
  (x): x is Exclude<NotificationType, 'system'> => x !== 'system',
);

/** Faqat artist / leybl (studio) hisoblariga tegishli turlar — oddiy tinglovchiga ko'rsatilmaydi. */
export const CREATOR_NOTIFICATION_TYPES: readonly NotificationType[] = [
  'moderation_result',
  'contract_required',
  'label_invitation',
  'payout',
  'royalty_statement',
  'artist_weekly',
];

const CREATOR_ROLES: readonly Role[] = ['artist', 'label_member', 'staff'];

/** Sozlamalar ekranida ko'rinadigan turlar: tinglovchi uchun studio turlari yashiriladi. */
export function visibleNotificationTypes(
  roles: readonly Role[] | undefined,
): Exclude<NotificationType, 'system'>[] {
  const creator = (roles ?? []).some((r) => CREATOR_ROLES.includes(r));
  return creator
    ? [...EDITABLE_NOTIFICATION_TYPES]
    : EDITABLE_NOTIFICATION_TYPES.filter((x) => !CREATOR_NOTIFICATION_TYPES.includes(x));
}
