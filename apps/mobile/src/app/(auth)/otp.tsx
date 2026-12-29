import { haptics } from '@/lib/haptics';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { api } from '@/api';
import { MOCK_OTP_CODE } from '@/api/mock/data';
import { formatE164ForDisplay, resendRemaining, sanitizeOtp } from '@/auth/phone';
import { AuthScaffold } from '@/components/AuthScaffold';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { loginErrorMessage } from '@/features/authErrors';
import { completeLogin } from '@/features/authNavigation';
import { usePublicSettings } from '@/features/listener/clientConfig';
import { openTelegram } from '@/features/telegram';
import { env } from '@/lib/env';
import { authFlows } from '@/stores/auth';
import { useAuthFlow } from '@/stores/authFlow';
import { toast } from '@/stores/toast';
import { colors, radius } from '@/theme';

const LENGTH = 6;

function fmt(sec: number) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

/**
 * OTP: bitta yashirin TextInput (iOS oneTimeCode / Android sms-otp avtoto'ldirish uchun),
 * ustida 6 ta katakcha. 6-raqam kiritilishi bilan avtomatik tekshiriladi.
 */
export default function OtpScreen() {
  const { t } = useTranslation();
  const { phone, sentAt, resendAfterSec, telegram, setSent, setTelegram } = useAuthFlow();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const input = useRef<TextInputInstance>(null);
  const shake = useSharedValue(0);
  const reduce = useReducedMotion();
  // Kod avval Telegram'ga borishi mumkin; qaysi kanaldan ketgani aytilmaydi (raqam ro'yxatda borligi bilinmasin).
  const settings = usePublicSettings();
  const telegramFirst = Boolean(settings.telegram_bot && settings.otp_telegram_first);
  const remaining = resendRemaining(sentAt, resendAfterSec, now);

  const verified = useRef(false);
  useEffect(() => {
    if (!phone && !telegram && !verified.current) router.replace('/login');
  }, [phone, telegram]);

  useEffect(() => {
    if (remaining <= 0) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [remaining]);

  const verify = async (value: string) => {
    if ((!phone && !telegram) || busy) return;
    setBusy(true);
    const res = telegram
      ? await authFlows.finishLogin(() =>
          api.auth.telegramBotVerify({ requestId: telegram.requestId, code: value }),
        )
      : await authFlows.verifyOtp(phone!, value);
    setBusy(false);
    if (res.kind === 'ok' || res.kind === 'mfa_required') {
      verified.current = true;
      haptics.success();
      completeLogin(res);
      return;
    }
    haptics.error();
    setError(loginErrorMessage(t, res));
    setCode('');
    if (!reduce)
      shake.value = withSequence(
        withTiming(-10, { duration: 50 }),
        withTiming(10, { duration: 50 }),
        withTiming(-6, { duration: 50 }),
        withTiming(0, { duration: 50 }),
      );
    input.current?.focus();
  };

  const onChange = (v: string) => {
    const next = sanitizeOtp(v, LENGTH);
    setError(null);
    setCode(next);
    if (next.length === LENGTH) void verify(next);
  };

  /** Yangi havola: eskisi eskirgan yoki urinishlar tugagan bo'lsa. */
  const restartTelegram = async () => {
    setError(null);
    setCode('');
    try {
      const r = await api.auth.telegramBotStart();
      setTelegram(r);
      if (!env.useMocks) await openTelegram(r.url);
    } catch (e) {
      setError(loginErrorMessage(t, authFlows.toLoginError(e)));
    }
  };

  const resend = async () => {
    if (!phone) return;
    const res = await authFlows.requestOtp(phone);
    if (res.kind === 'sent') {
      setSent(phone, res.sentAt, res.resendAfterSec);
      setNow(Date.now());
      setCode('');
      toast({ message: t('auth.codeSent'), tone: 'success' });
    } else if (res.kind === 'captcha') {
      router.replace('/captcha');
    } else {
      setError(loginErrorMessage(t, res, { telegramBot: settings.telegram_bot }));
    }
  };

  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));
  const cells = Array.from({ length: LENGTH }, (_, i) => code[i] ?? '');
  const activeIndex = Math.min(code.length, LENGTH - 1);

  const subtitle = telegram
    ? t('auth.telegramSubtitle')
    : t('auth.otpSubtitle', { phone: phone ? formatE164ForDisplay(phone) : '' });

  return (
    <AuthScaffold
      onBack={() => router.replace('/login')}
      title={t(
        telegram ? 'auth.telegramTitle' : telegramFirst ? 'auth.otpTitleAny' : 'auth.otpTitle',
      )}
      subtitle={subtitle}
    >
      <Pressable onPress={() => input.current?.focus()} accessible={false}>
        <Animated.View
          style={[styles.cells, shakeStyle]}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          {cells.map((c, i) => (
            <View
              key={i}
              style={[
                styles.cell,
                c ? styles.cellFilled : null,
                i === activeIndex && !busy ? styles.cellActive : null,
                error ? styles.cellError : null,
              ]}
            >
              <Text variant="title" style={styles.digit} maxFontSizeMultiplier={1.2}>
                {c}
              </Text>
            </View>
          ))}
        </Animated.View>
        <TextInput
          ref={input}
          value={code}
          onChangeText={onChange}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
          maxLength={LENGTH}
          autoFocus
          editable={!busy}
          caretHidden
          style={styles.hiddenInput}
          accessibilityLabel={t('auth.otpLabel')}
          accessibilityHint={subtitle}
          testID="otp-input"
        />
      </Pressable>

      {error ? (
        <Text
          variant="caption"
          color={colors.error}
          style={styles.center}
          accessibilityLiveRegion="assertive"
          accessibilityRole="alert"
        >
          {error}
        </Text>
      ) : busy ? (
        <Text variant="caption" style={styles.center} accessibilityLiveRegion="polite">
          {t('auth.verifying')}
        </Text>
      ) : null}

      {env.useMocks ? (
        <Text variant="caption" color={colors.accent} style={styles.center}>
          {t('auth.demoHint', { code: MOCK_OTP_CODE })}
        </Text>
      ) : null}

      {telegram ? (
        <View style={styles.actions}>
          <Button
            title={t('auth.telegramOpen')}
            icon="paper-plane"
            onPress={() => void openTelegram(telegram.url)}
            fullWidth
            testID="telegram-open"
          />
          <Button
            title={t('auth.telegramRestart')}
            kind="ghost"
            onPress={() => void restartTelegram()}
            fullWidth
          />
        </View>
      ) : (
        <View style={styles.actions}>
          {telegramFirst ? (
            <Text variant="caption" style={styles.center}>
              {t('auth.telegramHint')}
            </Text>
          ) : null}
          {remaining > 0 ? (
            <Text variant="body" style={styles.center} accessibilityLiveRegion="none">
              {t('auth.resendIn', { time: fmt(remaining) })}
            </Text>
          ) : (
            <Button
              title={t(telegramFirst ? 'auth.resendSms' : 'auth.resend')}
              kind="secondary"
              onPress={() => void resend()}
              fullWidth
            />
          )}
          <Button
            title={t('auth.changeNumber')}
            kind="ghost"
            onPress={() => router.replace('/login')}
            fullWidth
          />
        </View>
      )}
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  cells: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  cell: {
    flex: 1,
    maxWidth: 56,
    aspectRatio: 0.82,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellFilled: { borderColor: colors.borderStrong },
  cellActive: { borderColor: colors.accent },
  cellError: { borderColor: colors.error },
  digit: { fontVariant: ['tabular-nums'] },
  hiddenInput: {
    position: 'absolute',
    width: '100%',
    height: '100%',
    opacity: 0.011,
    color: 'transparent',
  },
  center: { textAlign: 'center' },
  actions: { gap: 8, marginTop: 8 },
});
