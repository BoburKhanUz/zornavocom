import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAdState } from '@/ads';
import { AdNowPlaying } from './AdNowPlaying';
import { MiniPlayer } from './MiniPlayer';
import { TabBar } from './TabBar';
import { useChromeVisible } from './useChromeInset';

/** Barcha ekranlar ustida turadigan pastki panel: mini pleyer + tablar. */
export function BottomChrome() {
  const visible = useChromeVisible();
  const adPlaying = useAdState((s) => s.current !== null);
  if (!visible) return null;
  return (
    <View pointerEvents="box-none" style={styles.wrap}>
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(9,9,11,0)', 'rgba(9,9,11,0.92)']}
        style={styles.fade}
      />
      {adPlaying ? <AdNowPlaying /> : <MiniPlayer />}
      <TabBar />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  fade: { position: 'absolute', left: 0, right: 0, top: -24, bottom: 0 },
});
