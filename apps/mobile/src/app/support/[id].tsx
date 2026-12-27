import {
  SUPPORT_LIMITS,
  formatDate,
  formatTicketNumber,
  type SupportMessage,
  type UserSupportTicketDetail,
} from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Attachments, type Attached } from '@/account/Attachments';
import { accountApi, accountKeys, isSafeDownloadUrl } from '@/account/api';
import { useAccountT } from '@/account/i18n';
import { AccountScreen, Card, Field, Pill, accountStyles, useErrorText } from '@/account/ui';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { toast } from '@/stores/toast';
import { colors, radius } from '@/theme';

function Bubble({ m, ticketId }: { m: SupportMessage; ticketId: string }) {
  const { t, locale } = useAccountT();
  const errorText = useErrorText();
  let when = m.createdAt.slice(0, 10);
  try {
    when = formatDate(m.createdAt, locale, { month: 'short', year: false, time: true });
  } catch {
    /* sana formati */
  }
  const open = async (assetId: string) => {
    try {
      const { url } = await accountApi().attachmentUrl(ticketId, assetId);
      if (isSafeDownloadUrl(url)) await Linking.openURL(url);
    } catch (e) {
      toast({ message: errorText(e), tone: 'error' });
    }
  };
  return (
    <View style={[styles.bubble, m.fromStaff ? styles.staff : styles.mine]}>
      <Text
        variant="caption"
        style={styles.meta}
      >{`${m.fromStaff ? t('support.team') : t('support.you')} · ${when}`}</Text>
      <Text variant="body" color={colors.text} selectable>
        {m.body}
      </Text>
      {m.attachments.map((a) => (
        <PressableScale
          key={a.id}
          onPress={() => void open(a.id)}
          style={styles.file}
          hitSlop={9}
          accessibilityRole="link"
          accessibilityLabel={t('support.attachment', { name: a.filename })}
        >
          <Icon name="attach" size={14} color={colors.text} />
          <Text variant="caption" numberOfLines={1}>
            {a.filename}
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}

/** Murojaat yozishmasi: javob yozish va "hal bo'ldi" deb belgilash. */
export default function TicketScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const { t } = useAccountT();
  const errorText = useErrorText();
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<Attached[]>([]);
  const q = useQuery({
    queryKey: accountKeys.ticket(id),
    queryFn: () => accountApi().ticket(id),
    enabled: Boolean(id),
  });
  const saved = (d: UserSupportTicketDetail) => {
    qc.setQueryData(accountKeys.ticket(id), d);
    void qc.invalidateQueries({ queryKey: accountKeys.tickets });
  };
  const reply = useMutation({
    mutationFn: () =>
      accountApi().replyTicket(id, {
        body: body.trim(),
        attachmentAssetIds: files.map((f) => f.id),
      }),
    onSuccess: (d) => {
      saved(d);
      setBody('');
      setFiles([]);
      toast({ message: t('support.replySent'), tone: 'success' });
    },
    onError: (e) => toast({ message: errorText(e), tone: 'error' }),
  });
  const resolve = useMutation({
    mutationFn: () => accountApi().resolveTicket(id),
    onSuccess: (d) => {
      saved(d);
      toast({ message: t('support.resolvedToast'), tone: 'success' });
    },
    onError: (e) => toast({ message: errorText(e), tone: 'error' }),
  });
  const tk = q.data;
  return (
    <AccountScreen title={t('support.title')} fallback="/support">
      {q.isError ? (
        isApiError(q.error) && q.error.statusCode === 404 ? (
          <EmptyState icon="help-circle-outline" title={t('support.notFound')} />
        ) : (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        )
      ) : !tk ? (
        <Skeleton width="100%" height={220} />
      ) : (
        <>
          <View style={accountStyles.gap}>
            <Text variant="caption">
              {t('support.number', { number: formatTicketNumber(tk.number) })}
            </Text>
            <Text variant="heading">{tk.subject}</Text>
            <Pill
              label={t(`support.status.${tk.status}`)}
              tone={tk.status === 'pending_user' ? 'accent' : 'muted'}
            />
          </View>
          <View style={styles.thread}>
            {tk.messages.map((m) => (
              <Bubble key={m.id} m={m} ticketId={tk.id} />
            ))}
          </View>
          {tk.status === 'closed' ? (
            <Card>
              <Text variant="body">{t('support.closedHint')}</Text>
            </Card>
          ) : (
            <Card>
              {tk.status === 'resolved' ? (
                <Text variant="body">{t('support.resolvedHint')}</Text>
              ) : null}
              <Field
                label={t('support.reply')}
                placeholder={t('support.replyPlaceholder')}
                value={body}
                onChangeText={setBody}
                multiline
                maxLength={SUPPORT_LIMITS.bodyMax}
              />
              <Attachments items={files} onChange={setFiles} />
              <View style={accountStyles.end}>
                {tk.status !== 'resolved' ? (
                  <Button
                    title={t('support.markResolved')}
                    icon="checkmark-circle-outline"
                    kind="ghost"
                    size="sm"
                    loading={resolve.isPending}
                    onPress={() => resolve.mutate()}
                  />
                ) : null}
                <Button
                  title={t('support.send')}
                  size="sm"
                  loading={reply.isPending}
                  disabled={body.trim().length < SUPPORT_LIMITS.bodyMin}
                  onPress={() => reply.mutate()}
                />
              </View>
            </Card>
          )}
        </>
      )}
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  thread: { gap: 10 },
  bubble: { maxWidth: '88%', gap: 4, padding: 12, borderRadius: radius.lg },
  staff: { alignSelf: 'flex-start', backgroundColor: colors.surfaceRaised, borderTopLeftRadius: 4 },
  mine: {
    alignSelf: 'flex-end',
    backgroundColor: 'rgba(250,204,21,0.14)',
    borderTopRightRadius: 4,
  },
  meta: { fontSize: 12 },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
});
