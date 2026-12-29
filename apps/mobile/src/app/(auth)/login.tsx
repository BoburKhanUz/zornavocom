import { haptics } from '@/lib/haptics';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
  useWindowDimensions,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { api } from '@/api';
import { MOCK_CAPTCHA_PHONE, MOCK_OTP_CODE } from '@/api/mock/data';
import { extractLocalDigits, formatLocalPhone, toE164, validateLocalPhone } from '@/auth/phone';
import { AuthScaffold } from '@/components/AuthScaffold';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { loginErrorMessage } from '@/features/authErrors';
import { completeLogin } from '@/features/authNavigation';
import { useGuestAccessClosed } from '@/features/listener/GuestAccessGate';
import { usePublicSettings } from '@/features/listener/clientConfig';
import { openTelegram } from '@/features/telegram';
import { env } from '@/lib/env';
import { SocialCancelled, useSocialSignIn, type SocialProvider } from '@/auth/useSocialSignIn';
import { authFlows, useAuth } from '@/stores/auth';
import { useFontScale } from '@/lib/qaFontScale';
import { phoneFieldFit } from '@/lib/responsive';
import { useAuthFlow } from '@/stores/authFlow';
import { toast } from '@/stores/toast';
import { colors, radius, noOutline } from '@/theme';

export default function LoginScreen() {
  const { t } = useTranslation();
  const [digits, setDigits] = useState(() => {
    const p = useAuthFlow.getState().phone;
    return p ? p.slice(4) : '';
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | 'phone' | SocialProvider>(null);
  const social = useSocialSignIn();
  const [focused, setFocused] = useState(false);
  const input = useRef<TextInputInstance>(null);
  const { width } = useWindowDimensions();
  const fontScale = useFontScale();
  const fit = phoneFieldFit(width, fontScale);
  const validation = validateLocalPhone(digits);
  // "Faqat akkaunt bilan" (`guest_access_mobile = false`): yopib bo'lmaydi — ilovaning qolgan qismi mehmonga yopiq.
  const loginOnly = useGuestAccessClosed();

  const onChange = (v: string) => {
    setError(null);
    setDigits(extractLocalDigits(v));
  };

  const submit = async () => {
    if (validation !== 'ok') {
      setError(validation === 'incomplete' ? t('auth.phoneIncomplete') : t('auth.unknownOperator'));
      haptics.warning();
      return;
    }
    const phone = toE164(digits);
    setBusy('phone');
    const res = await authFlows.requestOtp(phone);
    setBusy(null);
    switch (res.kind) {
      case 'sent':
        useAuthFlow.getState().setSent(phone, res.sentAt, res.resendAfterSec);
        router.replace('/otp');
        break;
      case 'captcha':
        useAuthFlow.getState().setPhone(phone);
        router.replace('/captcha');
        break;
      default:
        setError(loginErrorMessage(t, res, { telegramBot }));
    }
  };

  /** Telegram: bot ochiladi, raqam o'sha yerda yuboriladi, kod keyingi ekranda yoziladi. */
  const telegram = async () => {
    setBusy('telegram');
    try {
      const r = await api.auth.telegramBotStart();
      useAuthFlow.getState().setTelegram(r);
      router.replace('/otp');
      if (!env.useMocks) await openTelegram(r.url);
    } catch (e) {
      toast({ message: loginErrorMessage(t, authFlows.toLoginError(e)), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const provider = async (kind: Exclude<SocialProvider, 'telegram'>) => {
    setBusy(kind);
    let cancelled = false;
    const res = await authFlows.finishLogin(async () => {
      // Mock rejimida soxta token (mock server qabul qiladi); haqiqiy rejimda native SDK/OAuth.
      if (env.useMocks) {
        if (kind === 'google') return api.auth.google('mock-google-id-token');
        return api.auth.apple({ identityToken: 'mock.apple.token' });
      }
      try {
        return await social[kind]();
      } catch (e) {
        if (e instanceof SocialCancelled) cancelled = true;
        throw e;
      }
    });
    setBusy(null);
    if (res.kind === 'ok' || res.kind === 'mfa_required') completeLogin(res);
    else if (!cancelled) toast({ message: loginErrorMessage(t, res), tone: 'error' });
  };
  const show = (kind: 'google' | 'apple') => env.useMocks || social.available[kind];
  const telegramBot = usePublicSettings().telegram_bot;

  return (
    <AuthScaffold
      brand
      title={t('auth.welcomeTitle')}
      subtitle={t('auth.welcomeSubtitle')}
      back={loginOnly ? 'none' : 'close'}
      onBack={() => {
        useAuth.getState().setPendingAction(null);
        if (router.canGoBack()) router.back();
        else router.replace('/');
      }}
      footer={
        <Text variant="caption" style={styles.terms}>
          {t('auth.terms')}
        </Text>
      }
    >
      {loginOnly ? (
        <View style={styles.notice} accessibilityRole="text" testID="login-required-notice">
          <Icon
            name="lock-closed-outline"
            size={18}
            color={colors.accent}
            accessibilityElementsHidden
          />
          <Text variant="caption" style={styles.noticeText}>
            {t('auth.loginRequiredNotice')}
          </Text>
        </View>
      ) : null}
      <View>
        <Text variant="label" style={styles.label} nativeID="phoneLabel">
          {t('auth.phoneLabel')}
        </Text>
        <View
          style={[
            styles.phoneBox,
            focused && styles.phoneFocused,
            error ? styles.phoneError : null,
          ]}
        >
          <View style={[styles.prefix, fit.tight && styles.prefixTight]}>
            {fit.showFlag ? (
              <Text
                variant="bodyStrong"
                style={styles.flag}
                maxFontSizeMultiplier={fit.maxScale}
                accessibilityElementsHidden
                importantForAccessibility="no"
              >
                🇺🇿
              </Text>
            ) : null}
            <Text
              variant="bodyStrong"
              style={styles.prefixText}
              maxFontSizeMultiplier={fit.maxScale}
            >
              +998
            </Text>
          </View>
          <TextInput
            ref={input}
            value={formatLocalPhone(digits)}
            onChangeText={onChange}
            placeholder={t('auth.phonePlaceholder')}
            placeholderTextColor={colors.textMuted}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            maxLength={12}
            autoFocus
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onSubmitEditing={() => void submit()}
            returnKeyType="done"
            style={[styles.phoneInput, fit.tight && styles.phoneInputTight]}
            accessibilityLabel={`${t('auth.phoneLabel')}, +998`}
            accessibilityLabelledBy="phoneLabel"
            maxFontSizeMultiplier={fit.maxScale}
            testID="phone-input"
          />
          {validation === 'ok' ? (
            <Icon
              name="checkmark-circle"
              size={22}
              color={colors.success}
              style={[styles.ok, fit.tight && styles.okTight]}
              accessibilityElementsHidden
            />
          ) : null}
        </View>
        {error ? (
          <Text
            variant="caption"
            color={colors.error}
            style={styles.error}
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
          >
            {error}
          </Text>
        ) : null}
      </View>

      <Button
        title={t('auth.getCode')}
        size="lg"
        fullWidth
        onPress={() => void submit()}
        loading={busy === 'phone'}
        disabled={busy !== null && busy !== 'phone'}
        testID="get-code"
      />

      {env.useMocks ? (
        <Text variant="caption" style={styles.demo}>
          {t('auth.demoHint', { code: MOCK_OTP_CODE })}
          {'\n'}
          {t('auth.demoCaptchaHint', {
            phone: `+998 ${formatLocalPhone(MOCK_CAPTCHA_PHONE.slice(4))}`,
          })}
        </Text>
      ) : null}

      <View style={styles.dividerRow}>
        <View style={styles.divider} />
        <Text variant="caption">{t('auth.or')}</Text>
        <View style={styles.divider} />
      </View>

      {show('apple') ? (
        <Button
          title={t('auth.continueApple')}
          kind="secondary"
          icon="logo-apple"
          size="lg"
          fullWidth
          onPress={() => void provider('apple')}
          loading={busy === 'apple'}
          disabled={busy !== null && busy !== 'apple'}
        />
      ) : null}
      {show('google') ? (
        <Button
          title={t('auth.continueGoogle')}
          kind="secondary"
          icon="logo-google"
          size="lg"
          fullWidth
          onPress={() => void provider('google')}
          loading={busy === 'google'}
          disabled={busy !== null && busy !== 'google'}
        />
      ) : null}
      {env.useMocks || telegramBot ? (
        <Button
          title={t('auth.continueTelegram')}
          kind="secondary"
          icon="paper-plane"
          testID="telegram-login"
          size="lg"
          fullWidth
          onPress={() => void telegram()}
          loading={busy === 'telegram'}
          disabled={busy !== null && busy !== 'telegram'}
        />
      ) : null}
      <Button
        title={t('auth.continueEmail')}
        kind="ghost"
        icon="mail-outline"
        size="lg"
        fullWidth
        onPress={() => router.replace('/email')}
      />
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: 8, color: colors.textSecondary },
  phoneBox: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1.5,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  phoneFocused: { borderColor: colors.accent },
  phoneError: { borderColor: colors.error },
  prefix: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    alignSelf: 'stretch',
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  prefixTight: { paddingHorizontal: 8, gap: 4 },
  phoneInputTight: { fontSize: 18, letterSpacing: 0, paddingHorizontal: 8 },
  okTight: { marginRight: 8 },
  flag: { fontSize: 18 },
  prefixText: { fontSize: 18, fontVariant: ['tabular-nums'] },
  phoneInput: {
    flex: 1,
    minWidth: 0,
    ...noOutline,
    color: colors.text,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 20,
    letterSpacing: 0.5,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontVariant: ['tabular-nums'],
  },
  ok: { marginRight: 14 },
  error: { marginTop: 8 },
  demo: { textAlign: 'center', color: colors.accent },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 4 },
  divider: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.borderStrong },
  terms: { textAlign: 'center', marginTop: 24 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.surfaceRaised,
  },
  noticeText: { flex: 1, color: colors.text },
});
