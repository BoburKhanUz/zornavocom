import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { adController, useAdState } from '@/ads';
import { adsApi } from '@/ads/api';
import { Cover } from '@/components/ui/Cover';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { colors, radius } from '@/theme';

/** Banner ko'rinishi 1 soniyadan keyin qayd etiladi (bosh sahifa yuqorisida — ekranda). */
const VIEW_MS = 1000;

/** Bepul foydalanuvchiga bosh sahifada banner. Premium yoki `ads_enabled=false` — hech narsa. */
export function AdBanner() {
  const { t } = useTranslation();
  const allowed = useAdState((s) => s.allowed);
  const q = useQuery({
    queryKey: ['ads', 'banner'],
    queryFn: () => adsApi().next('banner'),
    enabled: allowed,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const ad = allowed ? q.data?.ad : null;
  useEffect(() => {
    if (!ad) return;
    const id = setTimeout(() => void adController.trackView(ad, VIEW_MS), VIEW_MS);
    return () => clearTimeout(id);
  }, [ad]);
  if (!ad || (!ad.title && !ad.mediaUrl)) return null;
  return (
    <PressableScale
      testID="ad-banner"
      accessibilityRole="link"
      accessibilityLabel={`${t('ads.sponsored')}: ${ad.title ?? ''}`}
      onPress={() => void adController.click(ad)}
      style={styles.card}
      scaleTo={0.98}
    >
      {ad.mediaUrl && /^https:\/\//.test(ad.mediaUrl) ? (
        <Cover uri={ad.mediaUrl} size={56} radius={8} />
      ) : null}
      <View style={styles.meta}>
        <View style={styles.badge}>
          <Text variant="caption" style={styles.badgeText}>
            {t('ads.sponsored')}
          </Text>
        </View>
        {ad.title ? (
          <Text variant="label" numberOfLines={1}>
            {ad.title}
          </Text>
        ) : null}
        {ad.body ? (
          <Text variant="caption" numberOfLines={2}>
            {ad.body}
          </Text>
        ) : null}
      </View>
      {ad.clickUrl ? (
        <Text variant="label" color={colors.accent}>
          {t('ads.learnMore')}
        </Text>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  meta: { flex: 1, gap: 2 },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 4,
    paddingHorizontal: 6,
  },
  badgeText: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
});
