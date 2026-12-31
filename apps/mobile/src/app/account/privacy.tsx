import type { AccountDeletionStatus, DataRequestView, ReauthMethod } from '@zornavo/shared';
import { formatDate } from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, StyleSheet, Switch, View } from 'react-native';
import { accountApi, accountKeys, isSafeDownloadUrl } from '@/account/api';
import { useAccountT } from '@/account/i18n';
import {
  AccountScreen,
  Card,
  Choice,
  Field,
  LinkRow,
  Pill,
  accountStyles,
  useErrorText,
} from '@/account/ui';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { openLegalPage } from '@/features/legal/LegalBanner';
import { useFontScale } from '@/lib/qaFontScale';
import { textBasis } from '@/lib/responsive';
import { sk } from '@/social/hooks';
import { personalRecsOn, supporterBadgesShown, useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';

function useDate() {
  const { locale } = useAccountT();
  return (iso: string | null | undefined) => {
    if (!iso) return '';
    try {
      return formatDate(iso, locale, { month: 'long', year: true });
    } catch {
      return iso.slice(0, 10);
    }
  };
}

function RequestRow({ r }: { r: DataRequestView }) {
  const { t } = useAccountT();
  const date = useDate();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  // Yozuvga joy yetmasa holat/tugma keyingi qatorga o'tadi.
  const minWidth = textBasis(130, useFontScale());
  const expired = r.type === 'export' && r.status === 'completed' && !r.downloadReady;
  const download = async () => {
    setBusy(true);
    try {
      const { url } = await accountApi().exportDownload(r.id);
      if (isSafeDownloadUrl(url)) await Linking.openURL(url);
    } catch (e) {
      toast({ message: errorText(e), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.reqRow} testID="data-request-row">
      <View style={[styles.reqText, { minWidth }]}>
        <Text variant="bodyStrong">
          {r.type === 'export' ? t('privacy.typeExport') : t('privacy.typeDelete')}
        </Text>
        <Text variant="caption">
          {t('privacy.requestedAt', { date: date(r.createdAt) })}
          {r.downloadReady && r.expiresAt
            ? ` · ${t('privacy.availableUntil', { date: date(r.expiresAt) })}`
            : ''}
        </Text>
      </View>
      {r.downloadReady ? (
        <Button
          title={t('privacy.download')}
          icon="download-outline"
          size="sm"
          loading={busy}
          onPress={() => void download()}
        />
      ) : (
        <Pill label={expired ? t('privacy.expired') : t(`privacy.status.${r.status}`)} />
      )}
    </View>
  );
}

/** Qayta tasdiqlash: API aytgan usullardan biri (parol / SMS / TOTP) yoki qayta kirish. */
function Reauth({ methods, onDone }: { methods: ReauthMethod[]; onDone(): void }) {
  const { t } = useAccountT();
  const errorText = useErrorText();
  const logout = useAuth((s) => s.logout);
  const [method, setMethod] = useState<ReauthMethod>(methods[0] ?? 'relogin');
  const [value, setValue] = useState('');
  const [smsSent, setSmsSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (method === 'relogin')
    return (
      <View style={accountStyles.gap}>
        <Text variant="body">{t('privacy.reauthRelogin')}</Text>
        <Button
          title={t('privacy.reauthReloginAction')}
          onPress={async () => {
            await logout();
            router.push('/login');
          }}
        />
      </View>
    );

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await accountApi().stepUp(
        method === 'password' ? { method, password: value } : { method, code: value.trim() },
      );
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const sendSms = async () => {
    setBusy(true);
    try {
      await accountApi().sendStepUpSms();
      setSmsSent(true);
      toast({ message: t('privacy.reauthSmsSent') });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const label =
    method === 'password'
      ? t('privacy.reauthPassword')
      : method === 'sms'
        ? t('privacy.reauthSms')
        : t('privacy.reauthTotp');
  const switchable = methods.filter(
    (m): m is 'password' | 'sms' => m === 'password' || m === 'sms',
  );
  return (
    <View style={accountStyles.gap}>
      <Text variant="subheading">{t('privacy.reauthTitle')}</Text>
      {switchable.length > 1 ? (
        <View style={accountStyles.gap}>
          {switchable.map((m) => (
            <Choice
              key={m}
              label={t(`privacy.useMethod.${m}`)}
              selected={method === m}
              onPress={() => {
                setMethod(m);
                setValue('');
                setError(null);
              }}
            />
          ))}
        </View>
      ) : null}
      {method === 'sms' && !smsSent ? (
        <Button
          title={t('privacy.reauthSendSms')}
          kind="secondary"
          loading={busy}
          onPress={() => void sendSms()}
        />
      ) : (
        <>
          <Field
            label={label}
            error={error}
            value={value}
            onChangeText={setValue}
            secureTextEntry={method === 'password'}
            keyboardType={method === 'password' ? 'default' : 'number-pad'}
            autoComplete={method === 'password' ? 'current-password' : 'one-time-code'}
            textContentType={method === 'password' ? 'password' : 'oneTimeCode'}
            autoFocus
          />
          <Button
            title={t('privacy.continue')}
            loading={busy}
            disabled={!value.trim()}
            onPress={() => void submit()}
          />
        </>
      )}
    </View>
  );
}

function DeleteFlow({ status, onCancel }: { status: AccountDeletionStatus; onCancel(): void }) {
  const { t } = useAccountT();
  const errorText = useErrorText();
  const qc = useQueryClient();
  const [step, setStep] = useState<'confirm' | 'reauth'>('confirm');
  const [reason, setReason] = useState('');
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => accountApi().requestDeletion(reason.trim() || undefined),
    onSuccess: () => {
      toast({ message: t('privacy.deleteRequested'), tone: 'success' });
      void qc.invalidateQueries({ queryKey: accountKeys.deletion });
      void qc.invalidateQueries({ queryKey: accountKeys.dataRequests });
      onCancel();
    },
    onError: (e) => {
      if (isApiError(e) && e.code === 'STEP_UP_REQUIRED') setStep('reauth');
      else setError(errorText(e));
    },
  });
  if (step === 'reauth')
    return <Reauth methods={status.reauthMethods} onDone={() => del.mutate()} />;
  return (
    <View style={accountStyles.gap}>
      <Text variant="subheading">{t('privacy.confirmTitle')}</Text>
      <Text variant="body">{t('privacy.grace', { days: status.graceDays })}</Text>
      <Field
        label={t('privacy.reason')}
        placeholder={t('privacy.reasonPlaceholder')}
        value={reason}
        onChangeText={setReason}
        multiline
        maxLength={1000}
      />
      <View style={styles.agree}>
        <Switch
          value={agree}
          onValueChange={setAgree}
          trackColor={{ true: colors.error, false: '#3f3f46' }}
          thumbColor={colors.text}
          accessibilityLabel={t('privacy.understand', { days: status.graceDays })}
          testID="delete-agree"
        />
        <Text variant="body" style={styles.flex}>
          {t('privacy.understand', { days: status.graceDays })}
        </Text>
      </View>
      {error ? (
        <Text variant="caption" color={colors.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <View style={accountStyles.end}>
        <Button title={t('privacy.cancel')} kind="ghost" onPress={onCancel} />
        <Button
          title={t('privacy.deleteSubmit')}
          kind="danger"
          disabled={!agree}
          loading={del.isPending}
          onPress={() => (status.reauthFresh ? del.mutate() : setStep('reauth'))}
          testID="delete-submit"
        />
      </View>
    </View>
  );
}

/** Maxfiylik va maʼlumotlar: eksport so'rovi, tarix va yuklab olish; hisobni o'chirish (imtiyoz muddati, bekor qilish). */
/** Ommaviy profil: erta tinglash qo'llab-quvvatlovchi nishonlari (standart — ko'rinadi). */
function SupporterBadgesCard() {
  const { t } = useAccountT();
  const shown = useAuth((s) => supporterBadgesShown(s.user));
  const setShow = useAuth((s) => s.setShowSupporterBadges);
  // Kalit saqlash davomida ham bosiladi: store so'rovlarni ketma-ket yuboradi (faqat oxirgi tanlov), xatoda —
  // server tasdiqlagan qiymatga qaytaradi.
  const change = (v: boolean) => {
    setShow(v).catch(() => toast({ message: t('privacy.saveFailed'), tone: 'error' }));
  };
  return (
    <Card>
      <Text variant="heading">{t('privacy.profileTitle')}</Text>
      <View style={accountStyles.row}>
        <View style={styles.flex}>
          <Text variant="bodyStrong">{t('privacy.supporterBadges')}</Text>
          <Text variant="caption">{t('privacy.supporterBadgesHint')}</Text>
        </View>
        <Switch
          value={shown}
          onValueChange={change}
          trackColor={{ true: colors.accent, false: '#3f3f46' }}
          thumbColor={colors.text}
          {...({ activeThumbColor: colors.text } as object)}
          accessibilityLabel={t('privacy.supporterBadges')}
          testID="supporter-badges-switch"
        />
      </View>
    </Card>
  );
}

/** Shaxsiy tavsiyalar: cheklovni server qo'llaydi; saqlangach ekrandagi eski tavsiyalar ham almashtiriladi. */
function RecommendationsCard() {
  const { t } = useAccountT();
  const qc = useQueryClient();
  const on = useAuth((s) => personalRecsOn(s.user));
  const uid = useAuth((s) => s.user?.id ?? '');
  const save = useMutation({
    mutationFn: (v: boolean) => useAuth.getState().setPersonalizedRecommendations(v),
    onSuccess: () => {
      qc.removeQueries({ queryKey: sk.recommendations(uid) });
      qc.removeQueries({ queryKey: sk.discoverWeekly(uid) });
      void qc.invalidateQueries({ queryKey: ['home'] });
    },
    onError: () => toast({ message: t('privacy.saveFailed'), tone: 'error' }),
  });
  return (
    <Card>
      <Text variant="heading">{t('privacy.recsTitle')}</Text>
      <View style={accountStyles.row}>
        <View style={styles.flex}>
          <Text variant="bodyStrong">{t('privacy.personalRecs')}</Text>
          <Text variant="caption">{t('privacy.personalRecsHint')}</Text>
        </View>
        <Switch
          value={save.isPending ? save.variables : on}
          disabled={save.isPending}
          onValueChange={(v) => save.mutate(v)}
          trackColor={{ true: colors.accent, false: '#3f3f46' }}
          thumbColor={colors.text}
          {...({ activeThumbColor: colors.text } as object)}
          accessibilityLabel={t('privacy.personalRecs')}
          testID="personal-recs-switch"
        />
      </View>
      <LinkRow
        icon="information-circle-outline"
        label={t('privacy.howRecsWork')}
        inCard
        onPress={() => openLegalPage('how-recommendations-work')}
      />
    </Card>
  );
}

/** YouTube kliplariga berilgan ruxsat (shu qurilmada): yoqilsa ogohlantirish chiqmaydi, o'chirilsa yana so'raladi. */
function YoutubeCard() {
  const { t } = useAccountT();
  const uid = useAuth((s) => s.user?.id);
  const consentId = useSettings((s) => s.youtubeConsentUserId);
  const setConsent = useSettings((s) => s.setYoutubeConsent);
  if (!uid) return null;
  return (
    <Card>
      <Text variant="heading">{t('privacy.youtubeTitle')}</Text>
      <View style={accountStyles.row}>
        <View style={styles.flex}>
          <Text variant="bodyStrong">{t('privacy.youtubeConsent')}</Text>
          <Text variant="caption">{t('privacy.youtubeConsentHint')}</Text>
        </View>
        <Switch
          value={consentId === uid}
          onValueChange={(v) => setConsent(v ? uid : null)}
          trackColor={{ true: colors.accent, false: '#3f3f46' }}
          thumbColor={colors.text}
          {...({ activeThumbColor: colors.text } as object)}
          accessibilityLabel={t('privacy.youtubeConsent')}
          testID="youtube-consent-switch"
        />
      </View>
    </Card>
  );
}

export default function PrivacyScreen() {
  const { t } = useAccountT();
  const date = useDate();
  const errorText = useErrorText();
  const qc = useQueryClient();
  const authed = useAuth((s) => s.status === 'authed');
  const [deleting, setDeleting] = useState(false);
  const requests = useQuery({
    queryKey: accountKeys.dataRequests,
    queryFn: () => accountApi().dataRequests(),
    enabled: authed,
  });
  const deletion = useQuery({
    queryKey: accountKeys.deletion,
    queryFn: () => accountApi().deletionStatus(),
    enabled: authed,
  });
  const exportReq = useMutation({
    mutationFn: () => accountApi().requestExport(),
    onSuccess: () => {
      toast({ message: t('privacy.exportRequested'), tone: 'success' });
      void qc.invalidateQueries({ queryKey: accountKeys.dataRequests });
    },
    onError: (e) => toast({ message: errorText(e), tone: 'error' }),
  });
  const cancel = useMutation({
    mutationFn: () => accountApi().cancelDeletion(),
    onSuccess: () => {
      toast({ message: t('privacy.deletionCancelled'), tone: 'success' });
      void qc.invalidateQueries({ queryKey: accountKeys.deletion });
      void qc.invalidateQueries({ queryKey: accountKeys.dataRequests });
    },
    onError: (e) => toast({ message: errorText(e), tone: 'error' }),
  });

  if (!authed)
    return (
      <AccountScreen title={t('privacy.title')}>
        <Card>
          <Text variant="body">{t('privacy.signInRequired')}</Text>
          <Button title={t('privacy.signIn')} onPress={() => router.push('/login')} />
        </Card>
      </AccountScreen>
    );

  const pending = deletion.data?.pending;
  const exportBusy = requests.data?.some(
    (r) => r.type === 'export' && (r.status === 'pending' || r.status === 'processing'),
  );
  return (
    <AccountScreen title={t('privacy.title')}>
      <Text variant="body">{t('privacy.subtitle')}</Text>
      {pending ? (
        <View style={styles.pending} accessibilityRole="alert" testID="deletion-pending">
          <View style={accountStyles.row}>
            <Icon name="warning-outline" size={22} color={colors.error} />
            <Text variant="subheading" style={styles.flex}>
              {t('privacy.pendingTitle')}
            </Text>
          </View>
          <Text variant="body">
            {t('privacy.pendingHint', { date: date(pending.scheduledFor) })}
          </Text>
          <Button
            title={t('privacy.cancelDeletion')}
            kind="secondary"
            loading={cancel.isPending}
            onPress={() => cancel.mutate()}
          />
        </View>
      ) : null}

      <RecommendationsCard />

      <YoutubeCard />

      <SupporterBadgesCard />

      <Card>
        <Text variant="heading">{t('privacy.exportTitle')}</Text>
        <Text variant="body">{t('privacy.exportHint')}</Text>
        <Button
          title={t('privacy.exportRequest')}
          loading={exportReq.isPending}
          disabled={exportBusy}
          onPress={() => exportReq.mutate()}
        />
        <Text variant="overline" style={styles.overline}>
          {t('privacy.history')}
        </Text>
        {requests.isError ? (
          <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
        ) : requests.isLoading ? (
          <Skeleton width="100%" height={56} />
        ) : requests.data?.length ? (
          requests.data.map((r) => <RequestRow key={r.id} r={r} />)
        ) : (
          <Text variant="caption">{t('privacy.historyEmpty')}</Text>
        )}
      </Card>

      {!pending && deletion.data ? (
        <Card tone="danger">
          {deleting ? (
            <DeleteFlow status={deletion.data} onCancel={() => setDeleting(false)} />
          ) : (
            <>
              <Text variant="heading">{t('privacy.deleteTitle')}</Text>
              <Text variant="body">{t('privacy.deleteHint')}</Text>
              {(['deleteItem1', 'deleteItem2', 'deleteItem3', 'deleteItem4'] as const).map((k) => (
                <View key={k} style={styles.bullet}>
                  <Text variant="body">•</Text>
                  <Text variant="body" style={styles.flex}>
                    {t(`privacy.${k}`)}
                  </Text>
                </View>
              ))}
              <Text variant="bodyStrong">
                {t('privacy.grace', { days: deletion.data.graceDays })}
              </Text>
              <Text variant="caption">{t('privacy.deleteLegal')}</Text>
              <Text variant="caption">{t('privacy.exportFirst')}</Text>
              <Button
                title={t('privacy.deleteStart')}
                kind="danger"
                icon="trash-outline"
                onPress={() => setDeleting(true)}
                testID="delete-account"
              />
            </>
          )}
        </Card>
      ) : null}

      <Card>
        <Text variant="heading">{t('privacy.legalTitle')}</Text>
        <View style={accountStyles.divider} />
        <LinkRow
          inCard
          icon="shield-checkmark-outline"
          label={t('privacy.privacyPolicy')}
          onPress={() => openLegalPage('privacy')}
        />
        <LinkRow
          inCard
          icon="document-text-outline"
          label={t('privacy.terms')}
          onPress={() => openLegalPage('terms')}
        />
      </Card>
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  reqText: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  reqRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  pending: {
    gap: 10,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.5)',
    backgroundColor: 'rgba(239,68,68,0.1)',
  },
  overline: { marginTop: 8 },
  bullet: { flexDirection: 'row', gap: 8 },
  agree: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
