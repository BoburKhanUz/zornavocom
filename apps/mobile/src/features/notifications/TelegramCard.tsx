import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { api } from '@/api';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { openTelegram } from '@/features/telegram';
import { env } from '@/lib/env';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors, radius } from '@/theme';

const KEY = ['notifications', 'telegram'] as const;

export function useTelegramStatus(waiting = false) {
  const authed = useAuth((s) => s.status === 'authed');
  return useQuery({
    queryKey: KEY,
    queryFn: api.notifications.telegram,
    enabled: authed,
    refetchInterval: (q) => (waiting && !q.state.data?.linked ? 3000 : false),
  });
}

/** "Telegramga ulang" kartasi (bildirishnoma sozlamalari tepasida). Bot sozlanmagan bo'lsa ko'rinmaydi. */
export function TelegramCard() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [waiting, setWaiting] = useState(false);
  const { data, refetch } = useTelegramStatus(waiting);
  // Telegram'dan ilovaga qaytganda holat darhol yangilanadi.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refetch();
    });
    return () => sub.remove();
  }, [refetch]);
  const onError = () => toast({ message: t('inbox.error'), tone: 'error' });
  const link = useMutation({
    mutationFn: api.notifications.telegramLink,
    onSuccess: async (r) => {
      setWaiting(true);
      if (!env.useMocks) await openTelegram(r.url);
    },
    onError,
  });
  const unlink = useMutation({
    mutationFn: api.notifications.telegramUnlink,
    onSuccess: (s) => {
      setWaiting(false);
      qc.setQueryData(KEY, s);
    },
    onError,
  });
  if (!data?.available) return null;
  const on = data.linked && !data.blocked;
  const hint = data.blocked
    ? t('inbox.telegram_blocked')
    : on
      ? data.username
        ? `@${data.username}`
        : t('inbox.telegram_linked')
      : waiting
        ? t('inbox.telegram_waiting')
        : t('inbox.telegram_hint');
  return (
    <View style={styles.card} testID="telegram-card">
      <View style={styles.head}>
        <View style={styles.icon}>
          <Icon name="paper-plane" size={18} color="#fff" accessibilityElementsHidden />
        </View>
        <View style={styles.text}>
          <Text variant="bodyStrong">
            {on ? t('inbox.telegram_linked') : t('inbox.telegram_title')}
          </Text>
          <Text variant="caption" accessibilityLiveRegion="polite">
            {hint}
          </Text>
        </View>
      </View>
      {on ? (
        <Button
          title={t('inbox.telegram_disconnect')}
          kind="secondary"
          fullWidth
          loading={unlink.isPending}
          onPress={() => unlink.mutate()}
          testID="telegram-disconnect"
        />
      ) : (
        <Button
          title={t(waiting ? 'inbox.telegram_open' : 'inbox.telegram_connect')}
          fullWidth
          loading={link.isPending}
          onPress={() => link.mutate()}
          testID="telegram-connect"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 14,
    gap: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1272A3',
  },
  text: { flex: 1, minWidth: 0 },
});
