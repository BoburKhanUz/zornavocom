import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import {
  formatDate,
  linkEmailSchema,
  type AppleLogin,
  type AuthProvider,
  type IdentityInfo,
  type StepUpRequest,
  type TelegramLogin,
} from '@zornavo/shared';
import { api } from '@/api';
import { isApiError } from '@/api/errors';
import {
  extractLocalDigits,
  formatLocalPhone,
  sanitizeOtp,
  toE164,
  validateLocalPhone,
} from '@/auth/phone';
import { SocialCancelled, useSocialSignIn, type SocialHandlers } from '@/auth/useSocialSignIn';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { FormScrollView } from '@/components/FormScrollView';
import { ScreenHeader } from '@/components/ScreenHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import {
  PROVIDER_ORDER,
  canUnlink,
  missingProviders,
  stepUpMethods,
  type SocialProvider,
  type StepUpMethod,
} from '@/features/loginMethods';
import { apiErrorText } from '@/i18n';
import { env } from '@/lib/env';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors, noOutline, radius, contentColumn } from '@/theme';

const KEY = ['auth', 'identities'] as const;
const ICONS: Record<AuthProvider, IconName> = {
  phone: 'call-outline',
  email: 'mail-outline',
  google: 'logo-google',
  apple: 'logo-apple',
  telegram: 'paper-plane-outline',
};

/** Provayderdan olingan xom ma'lumot (kirish emas): bog'lash yoki step-up uchun. */
type Credential =
  | { kind: 'google'; idToken: string }
  | { kind: 'apple'; body: AppleLogin }
  | { kind: 'telegram'; data: TelegramLogin };
const credentialHandlers: SocialHandlers<Credential> = {
  google: async (idToken) => ({ kind: 'google', idToken }),
  apple: async (body) => ({ kind: 'apple', body }),
  telegram: async (data) => ({ kind: 'telegram', data }),
};
/** Mock rejim: login ekrani kabi soxta provayder ma'lumoti (mock server qabul qiladi). */
const mockCredential = (kind: SocialProvider): Credential =>
  kind === 'google'
    ? { kind, idToken: 'mock-google-id-token' }
    : kind === 'apple'
      ? { kind, body: { identityToken: 'mock.apple.identity.token.000' } }
      : {
          kind,
          data: {
            id: 1,
            first_name: 'Demo',
            username: 'zornavo_demo',
            auth_date: Math.floor(Date.now() / 1000),
            hash: 'mock',
          },
        };

class StepUpCancelled extends Error {}

type Sheet =
  { kind: 'phone' } | { kind: 'email' } | { kind: 'confirm'; identity: IdentityInfo } | null;

/** Profil → Sozlamalar → Kirish usullari: bog'langan usullar, yangi usul bog'lash, uzish (step-up bilan). */
export default function LoginMethodsScreen() {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  const qc = useQueryClient();
  const authed = useAuth((s) => s.status === 'authed');
  const q = useQuery({ queryKey: KEY, queryFn: api.auth.identities, enabled: authed });
  const list = q.data ?? [];
  const social = useSocialSignIn(credentialHandlers);
  const available = {
    google: env.useMocks || social.available.google,
    apple: env.useMocks || social.available.apple,
    telegram: env.useMocks || social.available.telegram,
  };

  const [sheet, setSheet] = useState<Sheet>(null);
  const [stepUp, setStepUp] = useState(false);
  const pending = useRef<{ resolve(): void; reject(e: unknown): void } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const errText = useCallback(
    (e: unknown): string => {
      if (!isApiError(e)) return t('errors.generic');
      if (e.code === 'OTP_INVALID') return t('auth.otpInvalid');
      if (e.code === 'OTP_EXPIRED') return t('auth.otpExpired');
      if (e.code === 'NETWORK_ERROR') return t('errors.network');
      return apiErrorText(e.code, e.details) ?? t('errors.generic');
    },
    [t],
  );
  const name = (p: AuthProvider) => t(`loginProviders.${p}`);
  const apply = (next: IdentityInfo[]) => qc.setQueryData(KEY, next);

  /** `STEP_UP_REQUIRED` → qayta tasdiqlash paneli; muvaffaqiyatdan keyin amal takrorlanadi. */
  const guard = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (!(isApiError(e) && e.code === 'STEP_UP_REQUIRED')) throw e;
      await new Promise<void>((resolve, reject) => {
        pending.current = { resolve, reject };
        setStepUp(true);
      });
      return fn();
    }
  }, []);
  const finishStepUp = (ok: boolean) => {
    setStepUp(false);
    const p = pending.current;
    pending.current = null;
    if (ok) p?.resolve();
    else p?.reject(new StepUpCancelled());
  };
  const fail = (e: unknown) => {
    if (!(e instanceof StepUpCancelled) && !(e instanceof SocialCancelled))
      toast({ message: errText(e), tone: 'error' });
  };

  const acquire = (kind: SocialProvider): Promise<Credential> =>
    env.useMocks ? Promise.resolve(mockCredential(kind)) : social[kind]();
  const linkSocial = (kind: SocialProvider) => {
    setBusy(kind);
    acquire(kind)
      .then((c) =>
        guard(() =>
          c.kind === 'google'
            ? api.auth.linkGoogle(c.idToken)
            : c.kind === 'apple'
              ? api.auth.linkApple(c.body)
              : api.auth.linkTelegram(c.data),
        ),
      )
      .then((next) => {
        apply(next);
        toast({ message: t('loginMethods.linked', { name: name(kind) }), tone: 'success' });
      }, fail)
      .finally(() => setBusy(null));
  };
  const unlink = (identity: IdentityInfo) => {
    setSheet(null);
    setBusy(identity.id);
    guard(() => api.auth.unlinkIdentity(identity.id))
      .then((next) => {
        apply(next);
        toast({
          message: t('loginMethods.unlinked', { name: name(identity.provider) }),
          tone: 'success',
        });
      }, fail)
      .finally(() => setBusy(null));
  };

  const header = (
    <ScreenHeader
      title={t('loginMethods.title')}
      right={
        <IconButton
          icon="close"
          label={t('common.close')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
        />
      }
    />
  );
  if (!authed) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        {header}
        <EmptyState
          icon="lock-closed-outline"
          title={t('errors.loginRequired')}
          actionLabel={t('profile.loginCta')}
          onAction={() => router.push('/login')}
        />
      </View>
    );
  }

  const sorted = [...list].sort(
    (a, b) => PROVIDER_ORDER.indexOf(a.provider) - PROVIDER_ORDER.indexOf(b.provider),
  );
  const missing = missingProviders(list, available);
  const fmt = (iso: string) => {
    try {
      return formatDate(iso, i18n.language);
    } catch {
      return iso;
    }
  };

  return (
    <View testID="screen-login-methods" style={[styles.root, { paddingTop: insets.top }]}>
      {header}
      <FormScrollView contentContainerStyle={[contentColumn, { paddingBottom: bottom + 24 }]}>
        <Text variant="caption" style={styles.hint}>
          {t('loginMethods.hint')}
        </Text>
        {q.isPending ? (
          <View style={styles.group}>
            {[0, 1].map((i) => (
              <View key={i} style={styles.row}>
                <Skeleton width={32} height={32} />
                <View style={styles.rowText}>
                  <Skeleton width="50%" height={14} />
                  <Skeleton width="35%" height={12} />
                </View>
              </View>
            ))}
          </View>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <>
            <View style={styles.group}>
              {sorted.map((i, idx) => {
                const unlinkable = canUnlink(list, i.id);
                const unverified = i.verified === false;
                const detail = i.privateRelay ? t('loginMethods.privateRelay') : i.detail;
                return (
                  <View
                    key={i.id}
                    style={[styles.row, idx === sorted.length - 1 && styles.rowLast]}
                    testID={`identity-${i.provider}`}
                  >
                    <View style={styles.rowIcon}>
                      <Icon name={ICONS[i.provider]} size={18} color={colors.text} />
                    </View>
                    <View style={styles.rowText}>
                      <View style={styles.identityHead}>
                        <View style={styles.titleLine}>
                          <Text variant="bodyStrong">{name(i.provider)}</Text>
                          {unverified ? (
                            <View style={styles.badge}>
                              <Text
                                variant="caption"
                                color={colors.warning}
                                style={styles.badgeText}
                              >
                                {t('loginMethods.unverified')}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <Button
                          title={t('loginMethods.unlink')}
                          size="sm"
                          kind="danger"
                          disabled={!unlinkable}
                          loading={busy === i.id}
                          accessibilityLabel={t('loginMethods.unlinkNamed', {
                            name: name(i.provider),
                          })}
                          onPress={() => setSheet({ kind: 'confirm', identity: i })}
                        />
                      </View>
                      {detail ? <Text variant="caption">{detail}</Text> : null}
                      <Text variant="caption" color={colors.textMuted}>
                        {t('loginMethods.linkedOn', { date: fmt(i.createdAt) })}
                      </Text>
                      {unverified ? (
                        <Text variant="caption" color={colors.warning}>
                          {t('loginMethods.unverifiedHint')}
                        </Text>
                      ) : null}
                      {!unlinkable ? (
                        <Text variant="caption" color={colors.textMuted}>
                          {t('loginMethods.lastMethod')}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>

            <Text variant="overline" style={styles.sectionTitle}>
              {t('loginMethods.addTitle')}
            </Text>
            {missing.length === 0 ? (
              <Text variant="caption" style={styles.hint}>
                {t('loginMethods.allLinked')}
              </Text>
            ) : (
              <View style={styles.group}>
                {missing.map((p, idx) => (
                  <Pressable
                    key={p}
                    accessibilityRole="button"
                    accessibilityLabel={t('loginMethods.linkNamed', { name: name(p) })}
                    disabled={busy === p}
                    onPress={() =>
                      p === 'phone' || p === 'email' ? setSheet({ kind: p }) : linkSocial(p)
                    }
                    style={({ pressed }) => [
                      styles.row,
                      idx === missing.length - 1 && styles.rowLast,
                      pressed && styles.pressed,
                    ]}
                    testID={`link-${p}`}
                  >
                    <View style={styles.rowIcon}>
                      <Icon name={ICONS[p]} size={18} color={colors.accent} />
                    </View>
                    <View style={styles.rowText}>
                      <Text variant="bodyStrong">
                        {t('loginMethods.linkNamed', { name: name(p) })}
                      </Text>
                    </View>
                    <Icon
                      name={busy === p ? 'hourglass-outline' : 'add-circle-outline'}
                      size={22}
                      color={colors.textMuted}
                    />
                  </Pressable>
                ))}
              </View>
            )}
          </>
        )}
      </FormScrollView>

      <BottomSheet
        visible={stepUp || sheet !== null}
        onClose={() => (stepUp ? finishStepUp(false) : setSheet(null))}
      >
        {stepUp ? (
          <StepUpPanel
            identities={list}
            available={available}
            acquire={acquire}
            errText={errText}
            onDone={() => finishStepUp(true)}
          />
        ) : sheet?.kind === 'phone' ? (
          <LinkPhonePanel
            guard={guard}
            errText={errText}
            onLinked={(next) => {
              setSheet(null);
              apply(next);
              toast({
                message: t('loginMethods.linked', { name: name('phone') }),
                tone: 'success',
              });
            }}
          />
        ) : sheet?.kind === 'email' ? (
          <LinkEmailPanel
            guard={guard}
            errText={errText}
            onLinked={(next, email) => {
              setSheet(null);
              apply(next);
              toast({ message: t('loginMethods.emailSent', { email }), tone: 'success' });
            }}
          />
        ) : sheet?.kind === 'confirm' ? (
          <View style={styles.sheet}>
            <Text variant="heading">
              {t('loginMethods.confirmUnlinkTitle', { name: name(sheet.identity.provider) })}
            </Text>
            <Text variant="caption">{t('loginMethods.confirmUnlinkBody')}</Text>
            <Button
              title={t('loginMethods.unlink')}
              kind="danger"
              fullWidth
              onPress={() => unlink(sheet.identity)}
              testID="confirm-unlink"
            />
            <Button
              title={t('loginMethods.cancel')}
              kind="ghost"
              fullWidth
              onPress={() => setSheet(null)}
            />
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
}

type Guard = <T>(fn: () => Promise<T>) => Promise<T>;

function CodeInput({
  value,
  onChange,
  onComplete,
}: {
  value: string;
  onChange(v: string): void;
  onComplete(v: string): void;
}) {
  const { t } = useTranslation();
  return (
    <TextInput
      value={value}
      onChangeText={(v) => {
        const c = sanitizeOtp(v);
        onChange(c);
        if (c.length === 6) onComplete(c);
      }}
      keyboardType="number-pad"
      textContentType="oneTimeCode"
      autoComplete="sms-otp"
      maxLength={6}
      autoFocus
      placeholder="••••••"
      placeholderTextColor={colors.textMuted}
      accessibilityLabel={t('loginStepUp.sms')}
      style={[styles.input, styles.code]}
      testID="code-input"
    />
  );
}

function LinkPhonePanel({
  guard,
  errText,
  onLinked,
}: {
  guard: Guard;
  errText(e: unknown): string;
  onLinked(list: IdentityInfo[]): void;
}) {
  const { t } = useTranslation();
  const [digits, setDigits] = useState('');
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phone = toE164(digits);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof StepUpCancelled)) setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.sheet}>
      <Text variant="heading">
        {t('loginMethods.linkNamed', { name: t('loginProviders.phone') })}
      </Text>
      <Text variant="caption">
        {step === 'phone'
          ? t('loginMethods.phoneHint')
          : t('loginMethods.codeSentTo', { phone: `+998 ${formatLocalPhone(digits)}` })}
      </Text>
      {step === 'phone' ? (
        <>
          <View style={styles.phoneRow}>
            <Text variant="bodyStrong" color={colors.textMuted}>
              +998
            </Text>
            <TextInput
              value={formatLocalPhone(digits)}
              onChangeText={(v) => setDigits(extractLocalDigits(v))}
              keyboardType="phone-pad"
              autoComplete="tel"
              autoFocus
              placeholder="90 123 45 67"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t('loginProviders.phone')}
              style={[styles.input, styles.flex]}
              testID="phone-input"
            />
          </View>
          {error ? (
            <Text variant="caption" color={colors.error} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <Button
            title={t('loginMethods.sendCode')}
            fullWidth
            loading={busy}
            disabled={validateLocalPhone(digits) !== 'ok'}
            onPress={() =>
              void run(async () => {
                await guard(() => api.auth.linkPhoneRequest(phone));
                setStep('code');
              })
            }
          />
        </>
      ) : (
        <>
          <CodeInput
            value={code}
            onChange={setCode}
            onComplete={(c) =>
              void run(async () => onLinked(await guard(() => api.auth.linkPhoneVerify(phone, c))))
            }
          />
          {error ? (
            <Text variant="caption" color={colors.error} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <Button
            title={t('loginMethods.verify')}
            fullWidth
            loading={busy}
            disabled={code.length < 6}
            onPress={() =>
              void run(async () =>
                onLinked(await guard(() => api.auth.linkPhoneVerify(phone, code))),
              )
            }
          />
          <Button
            title={t('loginMethods.changeNumber')}
            kind="ghost"
            fullWidth
            onPress={() => setStep('phone')}
          />
        </>
      )}
    </View>
  );
}

function LinkEmailPanel({
  guard,
  errText,
  onLinked,
}: {
  guard: Guard;
  errText(e: unknown): string;
  onLinked(list: IdentityInfo[], email: string): void;
}) {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    const parsed = linkEmailSchema.safeParse({ email, password });
    if (!parsed.success) return setError(t('loginMethods.emailInvalid'));
    setBusy(true);
    setError(null);
    try {
      onLinked(
        await guard(() => api.auth.linkEmail(parsed.data.email, parsed.data.password)),
        parsed.data.email,
      );
    } catch (e) {
      if (!(e instanceof StepUpCancelled)) setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.sheet}>
      <Text variant="heading">
        {t('loginMethods.linkNamed', { name: t('loginProviders.email') })}
      </Text>
      <Text variant="caption">{t('loginMethods.emailHint')}</Text>
      <TextInput
        value={email}
        onChangeText={(v) => setEmail(v.trim())}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        autoFocus
        placeholder="email@example.com"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={t('loginProviders.email')}
        style={styles.input}
        testID="email-input"
      />
      <TextInput
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        placeholder={t('loginMethods.password')}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={t('loginMethods.password')}
        style={styles.input}
        testID="password-input"
      />
      {error ? (
        <Text variant="caption" color={colors.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Button
        title={t('loginMethods.link')}
        fullWidth
        loading={busy}
        onPress={() => void submit()}
        testID="link-email-submit"
      />
    </View>
  );
}

function StepUpPanel({
  identities,
  available,
  acquire,
  errText,
  onDone,
}: {
  identities: IdentityInfo[];
  available: Record<SocialProvider, boolean>;
  acquire(kind: SocialProvider): Promise<Credential>;
  errText(e: unknown): string;
  onDone(): void;
}) {
  const { t } = useTranslation();
  const [totp, setTotp] = useState(false);
  const methods = stepUpMethods(identities, available, totp);
  const [picked, setPicked] = useState<StepUpMethod | null>(null);
  const method = picked && methods.includes(picked) ? picked : methods[0];
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [smsSent, setSmsSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phone = identities.find((i) => i.provider === 'phone')?.detail ?? '';

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      if (e instanceof SocialCancelled) return;
      if (isApiError(e) && e.code === 'STEP_UP_REQUIRES_TOTP') {
        setTotp(true);
        setCode('');
      }
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const submit = (body: StepUpRequest) =>
    run(async () => {
      await api.auth.stepUp(body);
      onDone();
    });
  const social = (kind: SocialProvider) =>
    run(async () => {
      const c = await acquire(kind);
      await api.auth.stepUp(
        c.kind === 'google'
          ? { method: 'google', idToken: c.idToken }
          : c.kind === 'apple'
            ? {
                method: 'apple',
                identityToken: c.body.identityToken,
                ...(c.body.nonce ? { nonce: c.body.nonce } : {}),
              }
            : { method: 'telegram', data: c.data },
      );
      onDone();
    });
  const label = (m: StepUpMethod) =>
    m === 'sms'
      ? t('loginStepUp.sms')
      : m === 'password'
        ? t('loginStepUp.password')
        : m === 'totp'
          ? t('loginStepUp.totp')
          : t('loginStepUp.social', { name: t(`loginProviders.${m}`) });

  return (
    <View style={styles.sheet} testID="step-up">
      <Text variant="heading">{t('loginStepUp.title')}</Text>
      <Text variant="caption">{t('loginStepUp.hint')}</Text>
      {methods.length > 1 ? (
        <View
          style={styles.chips}
          accessibilityRole="tablist"
          accessibilityLabel={t('loginStepUp.methods')}
        >
          {methods.map((m) => (
            <Pressable
              key={m}
              accessibilityRole="tab"
              accessibilityState={{ selected: m === method }}
              onPress={() => {
                setPicked(m);
                setError(null);
                setCode('');
              }}
              style={[styles.chip, m === method && styles.chipActive]}
            >
              <Text variant="label" color={m === method ? colors.onAccent : colors.text}>
                {label(m)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {!method ? (
        <Text variant="caption">{t('loginStepUp.noMethods')}</Text>
      ) : method === 'sms' ? (
        smsSent ? (
          <>
            <Text variant="caption">{t('loginStepUp.smsSent', { phone })}</Text>
            <CodeInput
              value={code}
              onChange={setCode}
              onComplete={(c) => void submit({ method: 'sms', code: c })}
            />
            <Button
              title={t('loginStepUp.confirm')}
              fullWidth
              loading={busy}
              disabled={code.length < 6}
              onPress={() => void submit({ method: 'sms', code })}
            />
          </>
        ) : (
          <Button
            title={t('loginStepUp.sendSms', { phone })}
            fullWidth
            loading={busy}
            testID="step-up-send-sms"
            onPress={() =>
              void run(async () => {
                await api.auth.requestStepUpSms();
                setSmsSent(true);
              })
            }
          />
        )
      ) : method === 'password' ? (
        <>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
            autoFocus
            placeholder={t('loginStepUp.password')}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={t('loginStepUp.password')}
            style={styles.input}
          />
          <Button
            title={t('loginStepUp.confirm')}
            fullWidth
            loading={busy}
            disabled={!password}
            onPress={() => void submit({ method: 'password', password })}
          />
        </>
      ) : method === 'totp' ? (
        <>
          <Text variant="caption">{t('loginStepUp.totpHint')}</Text>
          <CodeInput
            value={code}
            onChange={setCode}
            onComplete={(c) => void submit({ method: 'totp', code: c })}
          />
          <Button
            title={t('loginStepUp.confirm')}
            fullWidth
            loading={busy}
            disabled={code.length < 6}
            onPress={() => void submit({ method: 'totp', code })}
          />
        </>
      ) : (
        <>
          <Text variant="caption">
            {t('loginStepUp.socialHint', { name: t(`loginProviders.${method}`) })}
          </Text>
          <Button
            title={t('loginStepUp.social', { name: t(`loginProviders.${method}`) })}
            kind="secondary"
            fullWidth
            loading={busy}
            onPress={() => void social(method)}
          />
        </>
      )}
      {error ? (
        <Text variant="caption" color={colors.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  hint: { paddingHorizontal: 20, marginBottom: 12 },
  sectionTitle: { paddingHorizontal: 20, marginTop: 24, marginBottom: 8 },
  group: {
    marginHorizontal: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 64,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowLast: { borderBottomWidth: 0 },
  pressed: { backgroundColor: colors.surfaceRaised },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: { flex: 1, gap: 2, minWidth: 0 },
  // Izohlar tugma yonida tor ustunga siqilmasin: tugma nom bilan bir qatorda, izohlar pastda to'liq kenglikda.
  identityHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  titleLine: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 100,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 1,
    backgroundColor: 'rgba(250,204,21,0.15)',
  },
  badgeText: { fontSize: 11, fontFamily: 'Inter_700Bold' },
  sheet: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 12 },
  phoneRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
  input: {
    minWidth: 0,
    ...noOutline,
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1.5,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 16,
    fontSize: 17,
    fontFamily: 'Inter_500Medium',
  },
  code: { textAlign: 'center', letterSpacing: 8, fontSize: 22 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.surfaceRaised,
  },
  chipActive: { backgroundColor: colors.accent },
});
