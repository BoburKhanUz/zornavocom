import { useEffect, useMemo, useRef } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import type { Lyrics } from '@/api/types';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { colors } from '@/theme';

/** Joriy qator indeksi (vaqt bo'yicha). Testlanadi. */
export function activeLineIndex(lines: { timeMs: number | null }[], positionMs: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((lines[mid]!.timeMs ?? 0) <= positionMs) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/**
 * Qo'shiq matni. Sinxron bo'lsa joriy qator ajratiladi va avtomatik suriladi, qatorni bosish —
 * o'sha joyga o'tish (faqat `onSeek` berilganda; aks holda qatorlar interaktiv emas). Oddiy matn bo'lsa shunchaki ko'rsatiladi.
 */
export function LyricsView({
  lyrics,
  positionSec,
  onSeek,
  compact,
  active,
}: {
  lyrics: Lyrics;
  positionSec: number;
  onSeek?: (sec: number) => void;
  compact?: boolean;
  active: boolean;
}) {
  const { t } = useTranslation();
  const scroll = useRef<ScrollViewInstance>(null);
  const offsets = useRef<number[]>([]);
  const idx = useMemo(
    () => (lyrics.synced && active ? activeLineIndex(lyrics.lines, positionSec * 1000) : -1),
    [lyrics, positionSec, active],
  );

  useEffect(() => {
    if (idx < 0 || compact) return;
    const y = offsets.current[idx];
    if (y !== undefined) scroll.current?.scrollTo({ y: Math.max(0, y - 120), animated: true });
  }, [idx, compact]);

  if (!lyrics.synced) {
    const text = (
      <Text variant="subheading" style={styles.plain}>
        {lyrics.plain ??
          (lyrics.lines.length ? lyrics.lines.map((l) => l.text).join('\n') : t('player.noLyrics'))}
      </Text>
    );
    return compact ? text : <ScrollView contentContainerStyle={styles.plainPad}>{text}</ScrollView>;
  }

  const lines = compact
    ? lyrics.lines.slice(Math.max(0, idx - 1), Math.max(0, idx - 1) + 4)
    : lyrics.lines;

  const body = lines.map((line, i) => {
    const realIndex = compact ? Math.max(0, idx - 1) + i : i;
    const state = realIndex === idx ? 'current' : realIndex < idx ? 'past' : 'future';
    const text = (
      <Text
        variant="heading"
        style={[styles.line, compact && styles.compactLine]}
        color={
          state === 'current'
            ? colors.text
            : state === 'past'
              ? 'rgba(255,255,255,0.55)'
              : 'rgba(255,255,255,0.5)'
        }
      >
        {line.text}
      </Text>
    );
    const key = `${line.timeMs}-${realIndex}`;
    const onLayout = (e: LayoutChangeEvent) => {
      offsets.current[realIndex] = e.nativeEvent.layout.y;
    };
    // `onSeek` yo'q (masalan, to'liq pleyerdagi matn kartasi — kartaning o'zi tugma) — qatorlar oddiy matn: RN web'da
    // Pressable `<button>` bo'ladi va tugma ichida tugma ("<button> cannot contain a nested <button>") paydo bo'lardi.
    if (!onSeek) {
      return (
        <View key={key} onLayout={onLayout}>
          {text}
        </View>
      );
    }
    return (
      <PressableScale
        key={key}
        onLayout={onLayout}
        onPress={line.timeMs !== null ? () => onSeek(line.timeMs! / 1000) : undefined}
        disabled={line.timeMs === null}
        accessibilityRole="button"
        accessibilityState={{ selected: state === 'current' }}
        scaleTo={0.99}
      >
        {text}
      </PressableScale>
    );
  });

  if (compact) return <View>{body}</View>;
  return (
    <ScrollView
      ref={scroll}
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
    >
      {body}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingVertical: 24, paddingHorizontal: 24 },
  line: { paddingVertical: 8, fontSize: 24, lineHeight: 32 },
  compactLine: { fontSize: 19, lineHeight: 26, paddingVertical: 4 },
  plain: { lineHeight: 30, color: colors.text },
  plainPad: { paddingHorizontal: 24, paddingVertical: 16 },
});
