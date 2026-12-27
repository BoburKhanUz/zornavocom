import { haptics } from '@/lib/haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AuthScaffold } from '@/components/AuthScaffold';
import { TurnstileChallenge } from '@/components/captcha/TurnstileChallenge';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { loginErrorMessage } from '@/features/authErrors';
import { env } from '@/lib/env';
import { authFlows } from '@/stores/auth';
import { useAuthFlow } from '@/stores/authFlow';
import { colors, radius } from '@/theme';

/**
 * API OTP so'rovida CAPTCHA_REQUIRED qaytarsa ochiladi. Token olingach so'rov
 * X-Captcha-Token sarlavhasi bilan qayta yuboriladi va OTP ekraniga o'tiladi.
 */
export default function CaptchaScreen() {
  const { t, i18n } = useTranslation();
  const phone = useAuthFlow((s) => s.phone);
  const [state, setState] = useState<'idle' | 'sending' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  // Soxta katakcha faqat demo yig'ilishda. Haqiqiy yig'ilishda kalit unutilgan bo'lsa server uni baribir rad etardi —
  // foydalanuvchi berk ko'chaga kirmasin: sababini aytib, boshqa kirish usullariga qaytaramiz.
  const unavailable = !env.useMocks && !env.turnstileSiteKey;

  const onToken = async (token: string) => {
    if (!phone) return router.replace('/login');
    setState('sending');
    const res = await authFlows.requestOtp(phone, token);
    if (res.kind === 'sent') {
      haptics.success();
      useAuthFlow.getState().setSent(phone, res.sentAt, res.resendAfterSec);
      router.replace('/otp');
      return;
    }
    setState('error');
    setMessage(res.kind === 'captcha' ? t('auth.captchaFailed') : loginErrorMessage(t, res));
  };

  const onError = () => {
    setState('error');
    setMessage(t('auth.captchaFailed'));
  };

  return (
    <AuthScaffold
      onBack={() => router.replace('/login')}
      title={t('auth.captchaTitle')}
      subtitle={t('auth.captchaSubtitle')}
    >
      <View style={styles.card}>
        {state === 'sending' ? (
          <ActivityIndicator color={colors.accent} accessibilityLabel={t('auth.verifying')} />
        ) : unavailable ? (
          <Text variant="body" accessibilityRole="alert" testID="captcha-unavailable">
            {t('auth.captchaUnavailable')}
          </Text>
        ) : env.useMocks ? (
          // Sinov rejimi: haqiqiy Turnstile o'rniga belgilash katakchasi.
          <PressableScale
            style={styles.stub}
            onPress={() => void onToken('mock-turnstile-token')}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: false }}
            accessibilityLabel={t('auth.captchaCheckbox')}
          >
            <View style={styles.box}>
              <Icon name="shield-checkmark-outline" size={18} color={colors.accent} />
            </View>
            <Text variant="bodyStrong" style={styles.flex}>
              {t('auth.captchaCheckbox')}
            </Text>
            <Text variant="caption" maxFontSizeMultiplier={1}>
              Turnstile
            </Text>
          </PressableScale>
        ) : (
          <TurnstileChallenge
            siteKey={env.turnstileSiteKey}
            lang={i18n.language.slice(0, 2)}
            onToken={(tk) => void onToken(tk)}
            onError={onError}
          />
        )}
      </View>
      {message ? (
        <Text variant="caption" color={colors.error} accessibilityRole="alert">
          {message}
        </Text>
      ) : null}
      {unavailable ? (
        <Button
          title={t('auth.captchaOtherWays')}
          fullWidth
          onPress={() => router.replace('/login')}
        />
      ) : null}
      {state === 'error' ? (
        <Button
          title={t('common.retry')}
          kind="secondary"
          fullWidth
          onPress={() => {
            setState('idle');
            setMessage(null);
          }}
        />
      ) : null}
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 90,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    padding: 12,
  },
  stub: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 56,
    paddingHorizontal: 8,
  },
  box: {
    width: 32,
    height: 32,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1 },
});
