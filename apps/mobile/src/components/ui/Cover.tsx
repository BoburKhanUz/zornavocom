import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { getCoverColor } from '@/lib/coverColor';
import { radius as r } from '@/theme';

export interface CoverProps {
  uri: string | null | undefined;
  size: number | '100%';
  radius?: number;
  round?: boolean;
  style?: StyleProp<ViewStyle>;
  label?: string;
}

/** Muqova: yuklanguncha muqova rangidagi fon, yumshoq o'tish (cross-fade). */
export function Cover({ uri, size, radius = r.sm, round, style, label }: CoverProps) {
  const dim =
    size === '100%' ? { width: '100%' as const, aspectRatio: 1 } : { width: size, height: size };
  return (
    <View
      accessible={Boolean(label)}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      style={[
        dim,
        { borderRadius: round ? 9999 : radius, backgroundColor: getCoverColor(uri) },
        styles.clip,
        style,
      ]}
    >
      {uri ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={180}
          cachePolicy="memory-disk"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ clip: { overflow: 'hidden' } });
