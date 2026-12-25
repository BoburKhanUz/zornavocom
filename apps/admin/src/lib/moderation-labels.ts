/** I-10: moderatsiya elementi turi — relizlar uchun haqiqiy tur (Singl/EP/Albom/To'plam), boshqalar uchun umumiy tur. */
import type { AdminModerationItem } from '@zornavo/shared';
import type { AdminKey } from './i18n';

type T = (key: AdminKey) => string;

export function moderationTypeLabel(
  item: Pick<AdminModerationItem, 'type' | 'releaseType'>,
  t: T,
): string {
  return item.type === 'album' && item.releaseType
    ? t(`moderation.releaseTypes.${item.releaseType}` as AdminKey)
    : t(`moderation.types.${item.type}` as AdminKey);
}
