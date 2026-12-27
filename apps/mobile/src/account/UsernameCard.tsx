import {
  USERNAME_MAX_LENGTH,
  formatDate,
  normalizeUsername,
  type Locale,
  type UsernameAvailability,
} from '@zornavo/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Text } from '@/components/ui/Text';
import { validationText } from '@/i18n';
import { env } from '@/lib/env';
import { useSocialT } from '@/social/i18n';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors } from '@/theme';
import { useAccountT } from './i18n';
import { Card, Field, accountStyles, useErrorText } from './ui';
import { localUsernameCheck, usernameKeys, usernamesApi, usernameUrl } from './usernames';

const DEBOUNCE_MS = 400;
type Check =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'invalid'; code: string }
  | { kind: 'result'; result: UsernameAvailability };

/** Profil tahriri → ommaviy `@username`: jonli bandlik tekshiruvi, cooldown (settings), profil havolasini ulashish. */
export function UsernameCard() {
  const { t, locale } = useAccountT();
  const { t: st } = useSocialT();
  const errorText = useErrorText();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const status = useQuery({
    queryKey: usernameKeys.status,
    queryFn: () => usernamesApi.status(),
    enabled: Boolean(user),
  });
  const current = status.data?.username ?? user?.username ?? null;
  // Tahrirlanmagan bo'lsa — joriy nom (effekt bilan sinxronlash shart emas).
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? current ?? '';
  const [remote, setRemote] = useState<{
    value: string;
    result: UsernameAvailability | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const local = localUsernameCheck(value, current);
  const needsRemote = local === null;

  useEffect(() => {
    if (!needsRemote) return;
    let alive = true;
    const timer = setTimeout(() => {
      usernamesApi
        .check(value)
        .then((result) => alive && setRemote({ value, result }))
        .catch(() => alive && setRemote({ value, result: null }));
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [value, needsRemote]);
  const check: Check =
    local ??
    (remote?.value === value
      ? remote.result
        ? { kind: 'result', result: remote.result }
        : { kind: 'idle' }
      : { kind: 'checking' });

  if (!user) return null;
  const s = status.data;
  const locked = Boolean(s?.nextChangeAt);
  const canSave = !locked && !saving && check.kind === 'result' && check.result.available;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const next = await usernamesApi.set(normalizeUsername(value));
      qc.setQueryData(usernameKeys.status, next);
      useAuth.setState({ user: { ...user, username: next.username } });
      setDraft(null);
      toast({ message: t('username.saved'), tone: 'success' });
    } catch (e) {
      if (isApiError(e) && e.code === 'USERNAME_CHANGE_COOLDOWN') void status.refetch();
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const hint: { text: string; color: string } | null = (() => {
    switch (check.kind) {
      case 'checking':
        return { text: t('username.checking'), color: colors.textMuted };
      case 'invalid':
        return { text: validationText(check.code) ?? t('username.hint'), color: colors.error };
      case 'result': {
        const r = check.result;
        if (r.available) return { text: t('username.available'), color: colors.success };
        const text =
          r.reason === 'invalid'
            ? (validationText(r.validationCode) ?? t('username.hint'))
            : t(`username.${r.reason ?? 'taken'}`);
        return { text, color: r.reason === 'current' ? colors.textMuted : colors.error };
      }
      default:
        return null;
    }
  })();
  const link = current ? usernameUrl(env.webUrl, current) : null;
  const rules = s
    ? s.cooldownDays > 0
      ? t('username.rules', { days: s.cooldownDays, count: s.releaseDays })
      : t('username.rulesNoCooldown', { count: s.releaseDays })
    : '';

  return (
    <Card>
      <Field
        label={t('username.title')}
        value={value}
        onChangeText={(v) => {
          setError(null);
          setDraft(v);
        }}
        editable={!locked}
        maxLength={USERNAME_MAX_LENGTH + 1}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        placeholder="aziza.music"
        error={error}
        testID="username-input"
      />
      {!current && !hint ? <Text variant="caption">{t('username.notSet')}</Text> : null}
      {hint ? (
        <Text
          variant="caption"
          color={hint.color}
          accessibilityLiveRegion="polite"
          testID="username-status"
        >
          {hint.text}
        </Text>
      ) : null}
      <Text variant="caption">{`${t('username.hint')} ${rules}`.trim()}</Text>
      {locked && s?.nextChangeAt ? (
        <Text variant="caption" color={colors.accent} testID="username-cooldown">
          {t('username.cooldown', { date: formatDate(s.nextChangeAt, locale as Locale) })}
        </Text>
      ) : null}
      {link ? (
        <View style={styles.linkRow}>
          <Text variant="caption" numberOfLines={1} style={styles.link}>
            {t('username.profileLink', { link: link.replace(/^https?:\/\//, '') })}
          </Text>
          <IconButton
            icon="share-social-outline"
            label={st('share')}
            color={colors.textSecondary}
            onPress={() => void Share.share({ message: link, url: link })}
          />
        </View>
      ) : null}
      {!locked ? (
        <View style={accountStyles.end}>
          <Button
            title={t('username.save')}
            loading={saving}
            disabled={!canSave}
            onPress={() => void save()}
            testID="username-save"
          />
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  link: { flex: 1 },
});
