import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { RefreshControl, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  Extrapolation,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { darken, getCoverColor } from '@/lib/coverColor';
import { colors, contentColumn } from '@/theme';
import { useChromeInset } from './chrome/useChromeInset';
import { Cover } from './ui/Cover';
import { IconButton } from './ui/IconButton';
import { Text } from './ui/Text';

/**
 * Albom / pleylist / artist ekranlari uchun umumiy maket: muqova rangidan gradient fon,
 * aylantirilganda paydo bo'ladigan sarlavha paneli, parallaks muqova va pull-to-refresh.
 */
export function DetailLayout({
  title,
  coverUri,
  round,
  overline,
  subtitle,
  actions,
  children,
  refreshing,
  onRefresh,
  accentColor,
}: {
  title: string;
  coverUri: string | null | undefined;
  round?: boolean;
  overline?: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  accentColor?: string;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottom = useChromeInset();
  const { width, height } = useWindowDimensions();
  const y = useSharedValue(0);
  const base = accentColor ?? getCoverColor(coverUri);
  // Landshaftda balandlik bo'yicha ham cheklanadi (ro'yxat ko'rinib tursin)
  const coverSize = Math.min(width * 0.62, 280, Math.max(140, height * 0.45));
  const onScroll = useAnimatedScrollHandler((e) => {
    y.value = e.contentOffset.y;
  });

  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.value, [coverSize * 0.6, coverSize], [0, 1], Extrapolation.CLAMP),
  }));
  const coverStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: interpolate(y.value, [-120, 0, coverSize], [1.12, 1, 0.82], Extrapolation.CLAMP) },
    ],
    opacity: interpolate(y.value, [0, coverSize], [1, 0.25], Extrapolation.CLAMP),
  }));

  return (
    <View style={styles.flex}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: bottom + 24 }}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={Boolean(refreshing)}
              onRefresh={onRefresh}
              tintColor={colors.accent}
              colors={[colors.accent]}
              progressViewOffset={insets.top + 40}
            />
          ) : undefined
        }
      >
        <LinearGradient
          colors={[darken(base, 0.25), darken(base, 0.7), colors.bg]}
          locations={[0, 0.6, 1]}
          style={[styles.hero, { paddingTop: insets.top + 56 }]}
        >
          <Animated.View
            style={[styles.coverWrap, { borderRadius: round ? coverSize / 2 : 8 }, coverStyle]}
          >
            <Cover
              uri={coverUri}
              size={coverSize}
              round={round}
              radius={8}
              label={t('a11y.cover', { title })}
            />
          </Animated.View>
        </LinearGradient>
        {/* Planshetda ma'lumot va ro'yxat markaziy ustunda (gradient fon to'liq kenglikda qoladi). */}
        <View style={contentColumn}>
          <View style={styles.info}>
            {overline ? <Text variant="overline">{overline}</Text> : null}
            <Text variant="title" accessibilityRole="header" numberOfLines={3}>
              {title}
            </Text>
            {subtitle}
            {actions ? <View style={styles.actions}>{actions}</View> : null}
          </View>
          {children}
        </View>
      </Animated.ScrollView>

      <Animated.View
        pointerEvents="none"
        style={[
          styles.bar,
          { height: insets.top + 52, backgroundColor: darken(base, 0.6) },
          barStyle,
        ]}
      >
        <Text
          variant="subheading"
          numberOfLines={1}
          style={[styles.barTitle, { marginTop: insets.top }]}
        >
          {title}
        </Text>
      </Animated.View>
      <View style={[styles.back, { top: insets.top + 4 }]}>
        <IconButton
          icon="chevron-back"
          label={t('common.back')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={styles.backBtn}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  hero: { alignItems: 'center', paddingBottom: 20 },
  coverWrap: {
    shadowColor: '#000',
    shadowOpacity: 0.55,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  info: { paddingHorizontal: 16, gap: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, marginBottom: 8 },
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 64,
  },
  barTitle: { textAlign: 'center' },
  back: { position: 'absolute', left: 8 },
  backBtn: { backgroundColor: 'rgba(0,0,0,0.35)' },
});
