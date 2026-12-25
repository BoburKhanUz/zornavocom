import { Tabs } from 'expo-router/js-tabs';
import { colors } from '@/theme';

/** Tablar holati saqlanadi; tab paneli o'zimizniki (BottomChrome) — u barcha ekranlar ustida turadi. */
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={() => null}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.bg },
        animation: 'fade',
      }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="search" />
      <Tabs.Screen name="library" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
