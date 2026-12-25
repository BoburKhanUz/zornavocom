import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { api } from '@/api';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { env } from '@/lib/env';
import { kvStorage } from '@/lib/kvStorage';
import { useAuth } from '@/stores/auth';
import { colors, radius } from '@/theme';
import { formatLegalDate } from './format';

const DISMISS_KEY = 'zv-legal-dismissed-v1';

/** Huquqiy hujjat sahifasini veb-saytda ochish (mobil ilovada Markdown render qilinmaydi — bitta manba). */
export function openLegalPage(slug: string) {
  void Linking.openURL(`${env.webUrl}/${slug}`);
}

/**
 * Bosh sahifadagi banner: (1) kirgan foydalanuvchi joriy oferta/maxfiylikni qabul qilmagan bo'lsa — "Roziman";
 * (2) aks holda kutilayotgan o'zgarish (13²-modda: kuchga kirishidan ≥ 30 kun oldin xabar) — yopiladigan.
 */
export function LegalBanner() {
  const { t, i18n } = useTranslation();
  const authed = useAuth((s) => s.status === 'authed');
  const qc = useQueryClient();
  const locale = i18n.language;
  const [dismissed, setDismissed] = useState<string[] | null>(null);

  useEffect(() => {
    let alive = true;
    void Promise.resolve(kvStorage.getItem(DISMISS_KEY))
      .then((raw) => {
        let list: string[] = [];
        try {
          const parsed: unknown = raw ? JSON.parse(raw) : [];
          // Buzilgan / eski formatdagi qiymat `.includes` da yiqitmasin.
          if (Array.isArray(parsed))
            list = parsed.filter((x): x is string => typeof x === 'string');
        } catch {
          list = [];
        }
        if (alive) setDismissed(list);
      })
      .catch(() => alive && setDismissed([]));
    return () => {
      alive = false;
    };
  }, []);

  const updates = useQuery({
    queryKey: ['legal', 'updates', locale],
    queryFn: () => api.legal.updates(locale),
    staleTime: 3600_000,
    retry: false,
  });
  const acceptance = useQuery({
    queryKey: ['legal', 'acceptance'],
    queryFn: api.legal.acceptance,
    enabled: authed,
    retry: false,
  });
  const accept = useMutation({
    mutationFn: api.legal.accept,
    onSuccess: (data) => qc.setQueryData(['legal', 'acceptance'], data),
  });

  if (authed && acceptance.data?.needsAcceptance) {
    return (
      <View style={styles.card} accessibilityRole="alert">
        <Icon name="document-text-outline" size={20} color={colors.accent} />
        <View style={styles.body}>
          <Text variant="caption" color={colors.text}>
            {t('legal.acceptRequired')}
          </Text>
          <View style={styles.actions}>
            <PressableScale
              onPress={() => openLegalPage('terms')}
              accessibilityRole="link"
              accessibilityLabel={t('legal.terms')}
            >
              <Text variant="caption" color={colors.accent} style={styles.link}>
                {t('legal.terms')}
              </Text>
            </PressableScale>
            <PressableScale
              onPress={() => openLegalPage('privacy')}
              accessibilityRole="link"
              accessibilityLabel={t('legal.privacy')}
            >
              <Text variant="caption" color={colors.accent} style={styles.link}>
                {t('legal.privacy')}
              </Text>
            </PressableScale>
            <View style={styles.flex} />
            <PressableScale
              style={styles.cta}
              onPress={() => accept.mutate()}
              disabled={accept.isPending}
              accessibilityRole="button"
              accessibilityLabel={t('legal.accept')}
            >
              <Text variant="label" color={colors.onAccent}>
                {t('legal.accept')}
              </Text>
            </PressableScale>
          </View>
        </View>
      </View>
    );
  }

  if (!dismissed) return null;
  const item = (updates.data?.items ?? []).find(
    (u) => !dismissed.includes(`${u.code}:${u.version}`),
  );
  if (!item) return null;

  const dismiss = () => {
    const next = [...dismissed, `${item.code}:${item.version}`].slice(-20);
    setDismissed(next);
    void kvStorage.setItem(DISMISS_KEY, JSON.stringify(next));
  };

  return (
    <View style={styles.card} accessibilityRole="summary">
      <Icon name="document-text-outline" size={20} color={colors.accent} />
      <View style={styles.body}>
        <Text variant="caption" color={colors.text}>
          {t('legal.upcoming', {
            title: item.title,
            date: formatLegalDate(item.effectiveAt, locale),
          })}
        </Text>
        <PressableScale
          onPress={() => openLegalPage(item.slug)}
          accessibilityRole="link"
          accessibilityLabel={`${t('legal.more')}: ${item.title}`}
        >
          <Text variant="caption" color={colors.accent} style={styles.link}>
            {t('legal.more')}
          </Text>
        </PressableScale>
      </View>
      <PressableScale
        onPress={dismiss}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={t('legal.dismiss')}
      >
        <Icon name="close" size={18} color={colors.textSecondary} />
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.accentDeep,
    backgroundColor: colors.surface,
  },
  body: { flex: 1, gap: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  link: { textDecorationLine: 'underline' },
  flex: { flex: 1 },
  cta: {
    backgroundColor: colors.accent,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
});
