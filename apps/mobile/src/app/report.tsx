import {
  REPORTABLE_TARGETS,
  REPORT_REASONS_BY_TARGET,
  type ReportReason,
  type ReportableTarget,
} from '@zornavo/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { accountApi } from '@/account/api';
import { useAccountT } from '@/account/i18n';
import {
  AccountScreen,
  Card,
  Choice,
  Field,
  accountStyles,
  goBack,
  useErrorText,
} from '@/account/ui';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { openLegalPage } from '@/features/legal/LegalBanner';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';

const isTarget = (v: unknown): v is ReportableTarget =>
  typeof v === 'string' && (REPORTABLE_TARGETS as readonly string[]).includes(v);

/** Kontent ustidan shikoyat (`/report?type=track&id=...&title=...`). */
export default function ReportScreen() {
  const params = useLocalSearchParams<{ type?: string; id?: string; title?: string }>();
  const { t } = useAccountT();
  const errorText = useErrorText();
  const authed = useAuth((s) => s.status === 'authed');
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const type = isTarget(params.type) ? params.type : null;
  const id = typeof params.id === 'string' ? params.id : '';

  if (!type || !id) return <AccountScreen title={t('report.action')}>{null}</AccountScreen>;
  if (!authed)
    return (
      <AccountScreen title={t(`report.title.${type}`)}>
        <Card>
          <Text variant="body">{t('privacy.signInRequired')}</Text>
          <Button title={t('privacy.signIn')} onPress={() => router.push('/login')} />
        </Card>
      </AccountScreen>
    );

  const submit = async () => {
    if (!reason) return;
    if (reason === 'other' && !details.trim()) return setError(t('report.detailsRequired'));
    setBusy(true);
    setError(null);
    try {
      const r = await accountApi().report({
        targetType: type,
        targetId: id,
        reason,
        details: details.trim() || undefined,
      });
      toast({ message: r.created ? t('report.sent') : t('report.already'), tone: 'success' });
      goBack('/');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AccountScreen title={t(`report.title.${type}`)} fallback="/">
      {params.title ? (
        <Text variant="subheading" numberOfLines={2}>
          {params.title}
        </Text>
      ) : null}
      <Text variant="body">{t('report.subtitle')}</Text>
      <Card>
        <Text variant="label">{t('report.reason')}</Text>
        <View style={accountStyles.gap} accessibilityRole="radiogroup">
          {REPORT_REASONS_BY_TARGET[type].map((r) => (
            <Choice
              key={r}
              label={t(`report.reasons.${r}`)}
              selected={reason === r}
              onPress={() => setReason(r)}
              testID={`reason-${r}`}
            />
          ))}
        </View>
        {reason === 'copyright' ? (
          <Text
            variant="caption"
            onPress={() => openLegalPage('copyright')}
            accessibilityRole="link"
          >
            {t('report.copyrightHint')}
          </Text>
        ) : null}
        <Field
          label={t('report.details')}
          placeholder={t('report.detailsPlaceholder')}
          value={details}
          onChangeText={setDetails}
          multiline
          maxLength={2000}
        />
        {error ? (
          <Text variant="caption" color={colors.error} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <Button
          title={t('report.submit')}
          loading={busy}
          disabled={!reason}
          onPress={() => void submit()}
          testID="report-submit"
        />
      </Card>
    </AccountScreen>
  );
}
