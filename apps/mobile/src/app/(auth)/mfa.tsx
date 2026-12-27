import { haptics } from '@/lib/haptics';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { useTranslation } from 'react-i18next';
import { MOCK_OTP_CODE } from '@/api/mock/data';
import { normalizeMfaCode, type MfaMode } from '@/auth/mfa';
import { AuthScaffold } from '@/components/AuthScaffold';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { loginErrorMessage } from '@/features/authErrors';
import { closeAuth, completeLogin } from '@/features/authNavigation';
import { env } from '@/lib/env';
import { authFlows, useAuth } from '@/stores/auth';
import { colors, noOutline, radius } from '@/theme';

/**
 * SEC2-N01: 2FA tasdiqlash — kirishdan keyin (`mfaRequired`) yoki API `403 MFA_REQUIRED` qaytarganda ochiladi.
 * Autentifikator ilovasidagi 6 raqamli kod yoki bir martalik tiklash kodi → `POST /auth/mfa/verify`.
 */
export default function MfaScreen() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<MfaMode>('totp');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<TextInputInstance>(null);

  useEffect(() => {
    useAuth.getState().requireMfa();
  }, []);

  const submit = async (value = code) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await authFlows.verifyMfa(value, mode);
    setBusy(false);
    if (res.kind === 'ok') {
      haptics.success();
      completeLogin(res);
      return;
    }
    haptics.error();
    setCode('');
    if (res.kind === 'mfa_required') setError(t('mfa.errorGeneric'));
    else setError(loginErrorMessage(t, res));
    // Sessiya tugagan bo'lsa — qayta kirish.
    if (res.kind === 'error' && res.code === 'UNAUTHORIZED') router.replace('/login');
    input.current?.focus();
  };

  const cancel = async () => {
    await useAuth.getState().cancelMfa();
    closeAuth();
  };

  const onChange = (v: string) => {
    setError(null);
    if (mode === 'totp') {
      const next = normalizeMfaCode(v, 'totp');
      setCode(next);
      if (next.length === 6) void submit(next);
    } else setCode(v.slice(0, 24));
  };

  const switchMode = () => {
    setMode((m) => (m === 'totp' ? 'recovery' : 'totp'));
    setCode('');
    setError(null);
    setTimeout(() => input.current?.focus(), 50);
  };

  return (
    <AuthScaffold
      back="close"
      onBack={() => void cancel()}
      title={t('mfa.title')}
      subtitle={t(mode === 'totp' ? 'mfa.totpHint' : 'mfa.recoveryHint')}
    >
      <View style={styles.field}>
        <Text variant="label" style={styles.label}>
          {t(mode === 'totp' ? 'mfa.totpLabel' : 'mfa.recoveryLabel')}
        </Text>
        <TextInput
          ref={input}
          key={mode}
          value={code}
          onChangeText={onChange}
          autoFocus
          editable={!busy}
          keyboardType={mode === 'totp' ? 'number-pad' : 'default'}
          textContentType={mode === 'totp' ? 'oneTimeCode' : 'none'}
          autoComplete={
            mode === 'totp' ? (Platform.OS === 'android' ? 'sms-otp' : 'one-time-code') : 'off'
          }
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={mode === 'totp' ? 6 : 24}
          placeholder={mode === 'totp' ? '123456' : 'abcd-efgh'}
          placeholderTextColor={colors.textMuted}
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
          style={[
            styles.input,
            mode === 'totp' ? styles.totp : null,
            error ? styles.inputError : null,
          ]}
          accessibilityLabel={t(mode === 'totp' ? 'mfa.totpLabel' : 'mfa.recoveryLabel')}
          accessibilityHint={t(mode === 'totp' ? 'mfa.totpHint' : 'mfa.recoveryHint')}
          testID="mfa-input"
        />
      </View>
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
      ) : null}
      {env.useMocks ? (
        <Text variant="caption" color={colors.accent} style={styles.center}>
          {t('mfa.demoHint', { code: MOCK_OTP_CODE, recovery: 'demo-code' })}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button
          title={t('mfa.verify')}
          onPress={() => void submit()}
          loading={busy}
          disabled={!code}
          fullWidth
        />
        <Button
          title={t(mode === 'totp' ? 'mfa.useRecovery' : 'mfa.useTotp')}
          kind="secondary"
          onPress={switchMode}
          fullWidth
        />
        <Button title={t('mfa.cancel')} kind="ghost" onPress={() => void cancel()} fullWidth />
      </View>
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
  totp: { fontSize: 24, letterSpacing: 8, textAlign: 'center', fontVariant: ['tabular-nums'] },
  inputError: { borderColor: colors.error },
  center: { textAlign: 'center' },
  actions: { gap: 8, marginTop: 8 },
});
