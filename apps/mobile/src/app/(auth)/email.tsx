import { router } from 'expo-router';
import { emailLoginSchema, emailRegisterSchema, passwordForgotSchema } from '@zornavo/shared';
import { useRef, useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AuthScaffold } from '@/components/AuthScaffold';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { loginErrorMessage } from '@/features/authErrors';
import { completeLogin } from '@/features/authNavigation';
import { env } from '@/lib/env';
import { api } from '@/api';
import { isApiError } from '@/api/errors';
import { apiErrorText } from '@/i18n';
import { Icon } from '@/components/ui/Icon';
import { authFlows } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors, radius, noOutline } from '@/theme';

type Mode = 'login' | 'register' | 'forgot' | 'verifySent' | 'resetSent';

export default function EmailLoginScreen() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pwRef = useRef<TextInputInstance>(null);

  const switchMode = (m: Mode) => {
    setError(null);
    setMode(m);
  };

  /** Ro'yxatdan o'tish/tiklash: API doim bir xil 202 qaytaradi (email borligini oshkor qilmaydi). */
  const runAccepted = async (fn: () => Promise<unknown>, next: Mode) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      switchMode(next);
    } catch (e) {
      if (isApiError(e) && e.code === 'TOO_MANY_REQUESTS') {
        const d = e.details as { retryAfterSec?: number } | undefined;
        setError(t('auth.rateLimited', { sec: d?.retryAfterSec ?? 60 }));
      } else
        setError(
          isApiError(e) && e.code === 'NETWORK_ERROR'
            ? t('errors.network')
            : (isApiError(e) && apiErrorText(e.code, e.details)) || t('errors.generic'),
        );
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (mode === 'forgot') {
      const parsed = passwordForgotSchema.safeParse({ email: email.trim() });
      if (!parsed.success) return setError(t('auth.invalidEmail'));
      return runAccepted(() => api.auth.forgotPassword(parsed.data.email), 'resetSent');
    }
    if (mode === 'register') {
      const parsed = emailRegisterSchema.safeParse({
        email: email.trim(),
        password,
        displayName: name.trim(),
      });
      if (!parsed.success) {
        const field = parsed.error.issues[0]?.path[0];
        return setError(
          field === 'password'
            ? t('auth.passwordHint')
            : field === 'displayName'
              ? t('auth.nameLabel')
              : t('auth.invalidEmail'),
        );
      }
      return runAccepted(() => api.auth.emailRegister(parsed.data), 'verifySent');
    }
    const parsed = emailLoginSchema.safeParse({ email: email.trim(), password });
    if (!parsed.success) {
      setError(t('auth.invalidEmail'));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await authFlows.loginWithEmail(parsed.data.email, parsed.data.password);
    setBusy(false);
    if (res.kind === 'ok' || res.kind === 'mfa_required') completeLogin(res);
    else if (res.kind === 'error' && res.code === 'EMAIL_NOT_VERIFIED') switchMode('verifySent');
    else setError(loginErrorMessage(t, res));
  };

  if (mode === 'verifySent' || mode === 'resetSent') {
    const resend = () =>
      void runAccepted(
        () =>
          mode === 'verifySent'
            ? api.auth.resendVerification(email.trim())
            : api.auth.forgotPassword(email.trim()),
        mode,
      ).then(() => toast({ message: t('auth.linkResent') }));
    return (
      <AuthScaffold onBack={() => switchMode('login')} title={t('auth.checkEmailTitle')}>
        <View style={styles.sent}>
          <Icon name="mail-unread-outline" size={56} color={colors.accent} />
          <Text variant="body" style={styles.center}>
            {mode === 'verifySent'
              ? t('auth.checkEmailVerify', { email: email.trim() })
              : t('auth.checkEmailReset', { email: email.trim() })}
          </Text>
        </View>
        {error ? (
          <Text
            variant="caption"
            color={colors.error}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            {error}
          </Text>
        ) : null}
        <Button
          title={t('auth.backToLogin')}
          size="lg"
          fullWidth
          onPress={() => switchMode('login')}
        />
        <Button
          title={t('auth.resendLink')}
          kind="ghost"
          size="lg"
          fullWidth
          loading={busy}
          onPress={resend}
        />
      </AuthScaffold>
    );
  }

  const title =
    mode === 'register'
      ? t('auth.registerTitle')
      : mode === 'forgot'
        ? t('auth.forgotTitle')
        : t('auth.emailTitle');
  const primary =
    mode === 'register'
      ? t('auth.register')
      : mode === 'forgot'
        ? t('auth.sendLink')
        : t('auth.login');

  return (
    <AuthScaffold
      brand
      onBack={() => (mode === 'login' ? router.replace('/login') : switchMode('login'))}
      title={title}
    >
      {mode === 'forgot' ? <Text variant="body">{t('auth.forgotHint')}</Text> : null}
      {mode === 'register' ? (
        <View style={styles.field}>
          <Text variant="label" style={styles.label}>
            {t('auth.nameLabel')}
          </Text>
          <TextInput
            value={name}
            onChangeText={(v) => {
              setName(v);
              setError(null);
            }}
            placeholder={t('auth.namePlaceholder')}
            placeholderTextColor={colors.textMuted}
            textContentType="name"
            autoComplete="name"
            maxLength={80}
            returnKeyType="next"
            style={styles.input}
            accessibilityLabel={t('auth.nameLabel')}
          />
        </View>
      ) : null}
      <View style={styles.field}>
        <Text variant="label" style={styles.label}>
          {t('auth.emailLabel')}
        </Text>
        <TextInput
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            setError(null);
          }}
          placeholder={t('auth.emailPlaceholder')}
          placeholderTextColor={colors.textMuted}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="username"
          autoComplete="email"
          autoFocus
          returnKeyType={mode === 'forgot' ? 'go' : 'next'}
          onSubmitEditing={() => (mode === 'forgot' ? void submit() : pwRef.current?.focus())}
          style={styles.input}
          accessibilityLabel={t('auth.emailLabel')}
        />
      </View>
      {mode !== 'forgot' ? (
        <View style={styles.field}>
          <Text variant="label" style={styles.label}>
            {t('auth.passwordLabel')}
          </Text>
          <View style={styles.pwRow}>
            <TextInput
              ref={pwRef}
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                setError(null);
              }}
              secureTextEntry={!show}
              textContentType={mode === 'register' ? 'newPassword' : 'password'}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              autoCapitalize="none"
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
              style={[styles.input, styles.flex]}
              accessibilityLabel={t('auth.passwordLabel')}
            />
            <IconButton
              icon={show ? 'eye-off-outline' : 'eye-outline'}
              label={show ? t('auth.hidePassword') : t('auth.showPassword')}
              color={colors.textSecondary}
              onPress={() => setShow((v) => !v)}
              style={styles.eye}
            />
          </View>
          {mode === 'register' ? <Text variant="caption">{t('auth.passwordHint')}</Text> : null}
        </View>
      ) : null}
      {error ? (
        <Text
          variant="caption"
          color={colors.error}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {error}
        </Text>
      ) : null}
      <Button
        title={primary}
        size="lg"
        fullWidth
        loading={busy}
        disabled={
          !email || (mode !== 'forgot' && !password) || (mode === 'register' && !name.trim())
        }
        onPress={() => void submit()}
      />
      {mode === 'login' ? (
        <Button
          title={t('auth.forgotPassword')}
          kind="ghost"
          fullWidth
          onPress={() => switchMode('forgot')}
        />
      ) : null}
      {mode !== 'forgot' ? (
        <Button
          title={mode === 'login' ? t('auth.noAccount') : t('auth.haveAccount')}
          kind="ghost"
          fullWidth
          onPress={() => switchMode(mode === 'login' ? 'register' : 'login')}
        />
      ) : null}
      {env.useMocks && mode === 'login' ? (
        <Text variant="caption" color={colors.accent} style={styles.center}>
          {t('auth.demoEmailHint')}
        </Text>
      ) : null}
    </AuthScaffold>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { color: colors.textSecondary },
  input: {
    minWidth: 0,
    ...noOutline,
    minHeight: 56,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1.5,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 16,
    fontSize: 17,
    fontFamily: 'Inter_500Medium',
  },
  pwRow: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1, paddingRight: 52 },
  eye: { position: 'absolute', right: 6 },
  center: { textAlign: 'center' },
  sent: { alignItems: 'center', gap: 16, paddingVertical: 12 },
});
