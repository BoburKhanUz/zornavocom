import { StyleSheet, View } from 'react-native';

/**
 * SVG'siz progress halqasi: ikki yarim doira (har biri o'z yarmida kesiladi) burilish bilan to'ldiriladi.
 * Burchak hisoblash alohida (`ringRotations`) — testlanadi.
 */
export function ringRotations(progress: number): { right: number; left: number } {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  // "Yarim halqa" (yuqori + o'ng chegaralar) 45° burilganda o'ng yarmini (0°→180°) qoplaydi.
  return { right: 45 + Math.min(p, 0.5) * 360 - 180, left: 45 + Math.max(0, p - 0.5) * 360 };
}

export function ProgressRing({
  size,
  stroke,
  progress,
  color,
  track,
}: {
  size: number;
  stroke: number;
  progress: number;
  color: string;
  track: string;
}) {
  const { right, left } = ringRotations(progress);
  const half = size / 2;
  const arc = {
    width: size,
    height: size,
    borderRadius: half,
    borderWidth: stroke,
    borderColor: 'transparent',
    borderTopColor: color,
    borderRightColor: color,
  };
  return (
    <View style={{ width: size, height: size }} pointerEvents="none">
      <View
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: half, borderWidth: stroke, borderColor: track },
        ]}
      />
      <View style={[styles.clip, { left: half, width: half, height: size }]}>
        <View
          style={[
            arc,
            { position: 'absolute', left: -half, transform: [{ rotate: `${right}deg` }] },
          ]}
        />
      </View>
      <View style={[styles.clip, { left: 0, width: half, height: size }]}>
        <View
          style={[arc, { position: 'absolute', left: 0, transform: [{ rotate: `${left}deg` }] }]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({ clip: { position: 'absolute', top: 0, overflow: 'hidden' } });
