import { haptics } from '@/lib/haptics';
import { router, usePathname } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { usePlayerUi, type TabKey } from '@/stores/playerUi';
import { colors, layout } from '@/theme';

const TABS: {
  key: TabKey;
  href: '/' | '/search' | '/library' | '/profile';
  icon: IconName;
  active: IconName;
}[] = [
  { key: 'home', href: '/', icon: 'home-outline', active: 'home' },
  { key: 'search', href: '/search', icon: 'search-outline', active: 'search' },
  { key: 'library', href: '/library', icon: 'library-outline', active: 'library' },
  { key: 'profile', href: '/profile', icon: 'person-circle-outline', active: 'person-circle' },
];

const tabForPath = (p: string): TabKey | null => {
  if (p === '/') return 'home';
  const hit = TABS.find((t) => t.href !== '/' && p === t.href);
  return hit?.key ?? null;
};

export function TabBar() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const lastTab = usePlayerUi((s) => s.lastTab);
  const setLastTab = usePlayerUi((s) => s.setLastTab);
  const current = tabForPath(pathname);

  useEffect(() => {
    if (current) setLastTab(current);
  }, [current, setLastTab]);

  const active = current ?? lastTab;

  return (
    <View
      style={[
        styles.bar,
        { paddingBottom: insets.bottom, height: layout.tabBarHeight + insets.bottom },
      ]}
      accessibilityRole="tablist"
    >
      {TABS.map((tab) => {
        const selected = active === tab.key;
        return (
          <PressableScale
            key={tab.key}
            testID={`tab-${tab.key}`}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={t(`tabs.${tab.key}`)}
            style={styles.tab}
            scaleTo={0.9}
            onPress={() => {
              haptics.tap();
              setLastTab(tab.key);
              if (router.canDismiss()) router.dismissAll();
              router.navigate(tab.href);
            }}
          >
            <Icon
              name={selected ? tab.active : tab.icon}
              size={24}
              color={selected ? colors.accent : colors.textSecondary}
            />
            <Text
              variant="overline"
              style={styles.label}
              color={selected ? colors.accent : colors.textSecondary}
              maxFontSizeMultiplier={layout.tabLabelMaxFontScale}
              numberOfLines={1}
            >
              {t(`tabs.${tab.key}`)}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(9,9,11,0.97)',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: layout.tabBarHeight,
  },
  label: { fontSize: 10.5, letterSpacing: 0.2, textTransform: 'none' },
});
