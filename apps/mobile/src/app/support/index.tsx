import { formatDate, formatTicketNumber, type UserTicketCategory } from '@zornavo/shared';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { accountApi, accountKeys } from '@/account/api';
import { useAccountT } from '@/account/i18n';
import { AccountScreen, Card, Pill } from '@/account/ui';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { useAuth } from '@/stores/auth';
import { colors } from '@/theme';

/** Yordam: murojaatlar ro'yxati va yangi murojaat. */
export default function SupportListScreen() {
  const { t, locale } = useAccountT();
  const authed = useAuth((s) => s.status === 'authed');
  const q = useQuery({
    queryKey: accountKeys.tickets,
    queryFn: () => accountApi().tickets(),
    enabled: authed,
  });
  const fmt = (iso: string) => {
    try {
      return formatDate(iso, locale, { month: 'short', year: false });
    } catch {
      return iso.slice(0, 10);
    }
  };
  if (!authed)
    return (
      <AccountScreen title={t('support.title')}>
        <Card>
          <Text variant="body">{t('privacy.signInRequired')}</Text>
          <Button title={t('privacy.signIn')} onPress={() => router.push('/login')} />
        </Card>
      </AccountScreen>
    );
  return (
    <AccountScreen title={t('support.title')}>
      <Text variant="body">{t('support.subtitle')}</Text>
      <Button
        title={t('support.newTicket')}
        icon="add"
        onPress={() => router.push('/support/new')}
        testID="new-ticket"
      />
      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading ? (
        <Skeleton width="100%" height={140} />
      ) : !q.data?.length ? (
        <EmptyState
          icon="chatbubbles-outline"
          title={t('support.empty')}
          hint={t('support.emptyHint')}
        />
      ) : (
        <View style={styles.list} accessibilityLabel={t('support.myTickets')}>
          {q.data.map((tk) => (
            <PressableScale
              key={tk.id}
              style={styles.row}
              scaleTo={0.98}
              onPress={() => router.push(`/support/${tk.id}`)}
              accessibilityRole="button"
              accessibilityLabel={tk.subject}
            >
              <View style={styles.flex}>
                <View style={styles.titleRow}>
                  {tk.awaitingYou ? (
                    <View style={styles.dot} accessibilityLabel={t('support.newReply')} />
                  ) : null}
                  <Text variant="bodyStrong" numberOfLines={1} style={styles.flex}>
                    {tk.subject}
                  </Text>
                </View>
                <Text variant="caption" numberOfLines={1}>
                  {`${formatTicketNumber(tk.number)} · ${t(`support.categories.${tk.category as UserTicketCategory}`)} · ${t('support.updated', { date: fmt(tk.updatedAt) })}`}
                </Text>
                <Pill
                  label={t(`support.status.${tk.status}`)}
                  tone={tk.status === 'pending_user' ? 'accent' : 'muted'}
                />
              </View>
              <Icon name="chevron-forward" size={18} color={colors.textMuted} />
            </PressableScale>
          ))}
        </View>
      )}
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: {
    borderRadius: 16,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
});
