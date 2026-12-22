import { router } from 'expo-router';
import { emailLoginSchema } from '@zornavo/shared';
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
import { authFlows } from '@/stores/auth';
import { colors, radius, noOutline } from '@/theme';

export default function EmailLoginScreen() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pwRef = useRef<TextInputInstance>(null);

  const submit = async () => {
    const parsed = emailLoginSchema.safeParse({ email: email.trim(), password });
    if (!parsed.success) {
      setError(t('auth.invalidEmail'));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await authFlows.loginWithEmail(parsed.data.email, parsed.data.password);
    setBusy(false);
    if (res.kind === 'ok') completeLogin(res);
    else setError(loginErrorMessage(t, res));
  };

  return (
    <AuthScaffold onBack={() => router.replace('/login')} title={t('auth.emailTitle')}>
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
          returnKeyType="next"
          onSubmitEditing={() => pwRef.current?.focus()}
          style={styles.input}
          accessibilityLabel={t('auth.emailLabel')}
        />
      </View>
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
            textContentType="password"
            autoComplete="current-password"
            autoCapitalize="none"
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
            style={[styles.input, styles.flex]}
            accessibilityLabel={t('auth.passwordLabel')}
          />
          <IconButton icon={show ? 'eye-off-outline' : 'eye-outline'} label={show ? t('auth.hidePassword') : t('auth.showPassword')} color={colors.textSecondary} onPress={() => setShow((v) => !v)} style={styles.eye} />
        </View>
      </View>
      {error ? (
        <Text variant="caption" color={colors.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Button title={t('auth.login')} size="lg" fullWidth loading={busy} disabled={!email || !password} onPress={() => void submit()} />
      {env.useMocks ? (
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
  input: { minWidth: 0, ...noOutline, minHeight: 56, borderRadius: radius.md, backgroundColor: colors.surfaceRaised, borderWidth: 1.5, borderColor: colors.border, color: colors.text, paddingHorizontal: 16, fontSize: 17, fontFamily: 'Inter_500Medium' },
  pwRow: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1, paddingRight: 52 },
  eye: { position: 'absolute', right: 6 },
  center: { textAlign: 'center' },
});
