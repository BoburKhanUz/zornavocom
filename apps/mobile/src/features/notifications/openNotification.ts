import type { ClientNotification } from '@zornavo/shared';
import { router } from 'expo-router';
import { Linking } from 'react-native';
import { openLegalPage } from '@/features/legal/LegalBanner';
import { notificationAction } from '@/features/notificationLinks';

/** Bildirishnoma bosilganda (inbox yoki push): mos ekran/hujjat/havola. Nishon yo'q — hech narsa (false). */
export function openNotificationTarget(n: Pick<ClientNotification, 'type' | 'data'>): boolean {
  const a = notificationAction(n);
  if (!a) return false;
  if (a.kind === 'route') router.push(a.path as never);
  else if (a.kind === 'legal') openLegalPage(a.slug);
  else void Linking.openURL(a.url);
  return true;
}
