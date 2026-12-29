import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { HomeBanner } from '@/api/types';
import { Cover } from '@/components/ui/Cover';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { colors, radius } from '@/theme';

const GAP = 12;
const PAD = 16;

/** Bannerdagi pleylist — tahririyat to'plami, ilovada u `/collection` sahifasida ochiladi. */
export function bannerHref({ type, id }: NonNullable<HomeBanner['target']>) {
  return type === 'playlist' ? (`/collection/${id}` as const) : (`/${type}/${id}` as const);
}

/** Admin bannerlari: telefonda ixcham qator, planshetda keng rasmli kartalar. Ko'p bo'lsa yonga suriladi. */
export function HomeBanners({ banners }: { banners: HomeBanner[] }) {
  const { t } = useTranslation();
  const { width: screen } = useWindowDimensions();
  const items = banners.filter((b) => b.target);
  if (!items.length) return null;
  const wide = screen >= 768;
  const room = Math.min(screen, 1000) - PAD * 2;
  const width = items.length === 1 ? room : wide ? (room - GAP) / 2 : Math.round(room * 0.9);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      scrollEnabled={items.length > 1}
      snapToInterval={width + GAP}
      decelerationRate="fast"
      contentContainerStyle={styles.list}
      style={styles.scroll}
    >
      {items.map((b) => {
        const kind = t(`home.banner_${b.target!.type}`);
        const subtitle = b.subtitle && b.subtitle !== b.title ? b.subtitle : null;
        return (
          <PressableScale
            key={b.id}
            scaleTo={0.985}
            testID={`home-banner-${b.id}`}
            onPress={() => router.push(bannerHref(b.target!))}
            accessibilityRole="link"
            accessibilityLabel={[kind, b.title, subtitle].filter(Boolean).join(', ')}
            style={[styles.card, wide && styles.cardWide, { width }]}
          >
            {wide ? (
              <>
                <View style={[StyleSheet.absoluteFill, styles.wideImage]} pointerEvents="none">
                  <Cover uri={b.imageUrl} size={width} radius={0} />
                </View>
                <LinearGradient
                  colors={['rgba(0,0,0,0.85)', 'rgba(0,0,0,0.5)', 'rgba(0,0,0,0.1)']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={StyleSheet.absoluteFill}
                />
              </>
            ) : (
              <Cover uri={b.imageUrl} size={64} radius={radius.md} />
            )}
            <View style={styles.text}>
              <Text variant="overline" color={colors.accent}>
                {kind}
              </Text>
              <Text variant={wide ? 'title' : 'subheading'} numberOfLines={2}>
                {b.title}
              </Text>
              {subtitle ? (
                <Text variant="caption" numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            {wide ? null : <Icon name="chevron-forward" size={20} color={colors.textSecondary} />}
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { marginBottom: 24 },
  list: { paddingHorizontal: PAD, gap: GAP },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    minHeight: 88,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  cardWide: { minHeight: 180, alignItems: 'flex-end', padding: 20, overflow: 'hidden' },
  wideImage: { justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
});
