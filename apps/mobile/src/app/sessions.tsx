import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Alert, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import type { SessionInfo } from '@zornavo/shared';
import { formatDate } from '@zornavo/shared';
import { api } from '@/api';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { describeSession, sessionIcon } from '@/features/sessionLabel';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors, radius, contentColumn } from '@/theme';

const KEY = ['auth', 'sessions'] as const;

function confirm(title: string, message: string, action: string, onOk: () => void, cancel: string) {
  if (Platform.OS === 'web') {
    onOk();
    return;
  }
  Alert.alert(title, message, [
    { text: cancel, style: 'cancel' },
    { text: action, style: 'destructive', onPress: onOk },
  ]);
}

/** Tinglovchi qurilmalari: ro'yxat, bitta qurilmani chiqarish, boshqalarini chiqarish, hamma joydan chiqish. */
export default function SessionsScreen() {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  const qc = useQueryClient();
  const authed = useAuth((s) => s.status === 'authed');
  const q = useQuery({ queryKey: KEY, queryFn: api.auth.sessions, enabled: authed });

  const revoke = useMutation({
    mutationFn: (id: string) => api.auth.revokeSession(id),
    onSuccess: (_r, id) => {
      qc.setQueryData<SessionInfo[]>(KEY, (old) => old?.filter((s) => s.id !== id));
      toast({ message: t('account.revoked'), tone: 'success' });
    },
    onError: () => toast({ message: t('errors.generic'), tone: 'error' }),
  });
  const revokeOthers = useMutation({
    mutationFn: api.auth.revokeOtherSessions,
    onSuccess: (r) => {
      qc.setQueryData<SessionInfo[]>(KEY, (old) => old?.filter((s) => s.current));
      toast({ message: t('account.revokedOthers', { count: r.revoked }), tone: 'success' });
    },
    onError: () => toast({ message: t('errors.generic'), tone: 'error' }),
  });
  const logoutAll = useMutation({
    mutationFn: api.auth.logoutAll,
    onSuccess: () => router.replace('/'),
    onError: () => toast({ message: t('errors.generic'), tone: 'error' }),
  });

  const fmt = (iso: string) => {
    try {
      return formatDate(iso, i18n.language, { month: 'short', year: false, time: true });
    } catch {
      return iso;
    }
  };

  const header = (
    <ScreenHeader
      title={t('account.sessions')}
      right={
        <IconButton
          icon="close"
          label={t('common.close')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
        />
      }
    />
  );

  if (!authed) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        {header}
        <EmptyState
          icon="lock-closed-outline"
          title={t('errors.loginRequired')}
          actionLabel={t('profile.loginCta')}
          onAction={() => router.push('/login')}
        />
      </View>
    );
  }

  const sessions = [...(q.data ?? [])].sort(
    (a, b) => Number(b.current) - Number(a.current) || b.lastUsedAt.localeCompare(a.lastUsedAt),
  );
  const others = sessions.filter((s) => !s.current).length;

  return (
    <View testID="screen-sessions" style={[styles.root, { paddingTop: insets.top }]}>
      {header}
      <ScrollView contentContainerStyle={[contentColumn, { paddingBottom: bottom + 24 }]}>
        <Text variant="caption" style={styles.hint}>
          {t('account.sessionsHint')}
        </Text>
        {q.isPending ? (
          <View style={styles.group}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.row}>
                <Skeleton width={32} height={32} />
                <View style={styles.rowText}>
                  <Skeleton width="60%" height={14} />
                  <Skeleton width="40%" height={12} />
                </View>
              </View>
            ))}
          </View>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <View style={styles.group}>
            {sessions.map((s) => {
              const place = [s.city, s.countryCode].filter(Boolean).join(', ');
              return (
                <View
                  key={s.id}
                  style={styles.row}
                  accessible
                  accessibilityLabel={describeSession(s) ?? t('account.unknownDevice')}
                >
                  <View style={styles.rowIcon}>
                    <Icon
                      name={sessionIcon(s.platform)}
                      size={18}
                      color={s.current ? colors.accent : colors.text}
                    />
                  </View>
                  <View style={styles.rowText}>
                    <View style={styles.head}>
                      <Text variant="bodyStrong" numberOfLines={2} style={styles.device}>
                        {describeSession(s) ?? t('account.unknownDevice')}
                      </Text>
                      {!s.current ? (
                        <Button
                          title={t('account.revoke')}
                          size="sm"
                          kind="secondary"
                          loading={revoke.isPending && revoke.variables === s.id}
                          onPress={() => revoke.mutate(s.id)}
                        />
                      ) : null}
                    </View>
                    <Text
                      variant="caption"
                      numberOfLines={2}
                      color={s.current ? colors.accent : undefined}
                    >
                      {s.current
                        ? t('account.thisDevice')
                        : t('account.lastActive', { time: fmt(s.lastUsedAt) })}
                      {place ? ` · ${place}` : ''}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        <View style={styles.actions}>
          {others > 0 ? (
            <Button
              title={t('account.revokeOthers')}
              kind="secondary"
              fullWidth
              loading={revokeOthers.isPending}
              onPress={() => revokeOthers.mutate()}
            />
          ) : null}
          <Button
            title={t('account.logoutAll')}
            kind="ghost"
            fullWidth
            loading={logoutAll.isPending}
            onPress={() =>
              confirm(
                t('account.logoutAllTitle'),
                t('account.logoutAllMessage'),
                t('account.logoutAll'),
                () => logoutAll.mutate(),
                t('common.cancel'),
              )
            }
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  hint: { paddingHorizontal: 20, marginBottom: 12 },
  group: {
    marginHorizontal: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 64,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Faollik va shahar tugma yonida tor ustunga siqilmasin — pastda to'liq kenglikda.
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  device: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 100 },
  rowText: { flex: 1, gap: 2, minWidth: 0 },
  actions: { marginHorizontal: 16, marginTop: 20, gap: 8 },
});
