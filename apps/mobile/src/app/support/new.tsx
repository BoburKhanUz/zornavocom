import { SUPPORT_LIMITS, USER_TICKET_CATEGORIES, type UserTicketCategory } from '@zornavo/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Attachments, type Attached } from '@/account/Attachments';
import { accountApi, accountKeys } from '@/account/api';
import { useAccountT } from '@/account/i18n';
import { AccountScreen, Card, Field, accountStyles, useErrorText } from '@/account/ui';
import { Button } from '@/components/ui/Button';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';

/** Yangi murojaat: turkum, mavzu, xabar va ixtiyoriy rasmlar. */
export default function NewTicketScreen() {
  const { t } = useAccountT();
  const errorText = useErrorText();
  const qc = useQueryClient();
  const [category, setCategory] = useState<UserTicketCategory>('payment');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<Attached[]>([]);
  const [error, setError] = useState<string | null>(null);
  const valid = subject.trim().length >= 3 && body.trim().length >= SUPPORT_LIMITS.bodyMin;
  const create = useMutation({
    mutationFn: () =>
      accountApi().createTicket({
        subject: subject.trim(),
        category,
        body: body.trim(),
        attachmentAssetIds: files.map((f) => f.id),
      }),
    onSuccess: (tk) => {
      toast({ message: t('support.sent'), tone: 'success' });
      void qc.invalidateQueries({ queryKey: accountKeys.tickets });
      router.replace(`/support/${tk.id}`);
    },
    onError: (e) => setError(errorText(e)),
  });
  return (
    <AccountScreen title={t('support.newTicket')} fallback="/support">
      <Card>
        <Text variant="label">{t('support.category')}</Text>
        <View style={accountStyles.wrap} accessibilityRole="radiogroup">
          {USER_TICKET_CATEGORIES.map((c) => (
            <PressableScale
              key={c}
              onPress={() => setCategory(c)}
              hitSlop={{ top: 4, bottom: 4 }}
              style={[styles.chip, category === c && styles.chipOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: category === c }}
              accessibilityLabel={t(`support.categories.${c}`)}
            >
              <Text variant="caption" color={category === c ? colors.onAccent : colors.text}>
                {t(`support.categories.${c}`)}
              </Text>
            </PressableScale>
          ))}
        </View>
        <Field
          label={t('support.subject')}
          placeholder={t('support.subjectPlaceholder')}
          value={subject}
          onChangeText={setSubject}
          maxLength={SUPPORT_LIMITS.subjectMax}
          testID="ticket-subject"
        />
        <Field
          label={t('support.message')}
          placeholder={t('support.messagePlaceholder')}
          hint={t('support.minChars', { count: SUPPORT_LIMITS.bodyMin })}
          value={body}
          onChangeText={setBody}
          multiline
          maxLength={SUPPORT_LIMITS.bodyMax}
          testID="ticket-body"
        />
        <Attachments items={files} onChange={setFiles} />
        {error ? (
          <Text variant="caption" color={colors.error} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <Button
          title={t('support.send')}
          loading={create.isPending}
          disabled={!valid}
          onPress={() => create.mutate()}
          testID="ticket-send"
        />
      </Card>
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  chip: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.surfaceRaised,
    minHeight: 36,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.accent },
});
