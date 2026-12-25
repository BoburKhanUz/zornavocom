import { ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Cover } from '@/components/ui/Cover';
import { Equalizer } from '@/components/ui/Equalizer';
import { IconButton } from '@/components/ui/IconButton';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { joinArtists } from '@/lib/format';
import { usePlayer } from '@/player';
import { colors } from '@/theme';

/** Navbat: joriy trek va keyingilari; bosish — o'tish, "−" — olib tashlash, strelkalar — tartib. */
export function QueueSheet() {
  const { t } = useTranslation();
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const playing = usePlayer((s) => s.status === 'playing');
  const { skipTo, removeFromQueue, moveInQueue } = usePlayer((s) => s);
  const current = queue[index];
  const upcoming = queue.slice(index + 1);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text variant="heading" style={styles.title} accessibilityRole="header">
        {t('player.queue')}
      </Text>
      {current ? (
        <>
          <Text variant="overline" style={styles.section}>
            {t('player.nowPlaying')}
          </Text>
          <View style={[styles.row, styles.current]}>
            <Cover uri={current.coverUrl} size={44} radius={6} />
            <View style={styles.meta}>
              <Text variant="bodyStrong" color={colors.accent} numberOfLines={1}>
                {current.title}
              </Text>
              <Text variant="caption" numberOfLines={1}>
                {joinArtists(current.artists)}
              </Text>
            </View>
            <Equalizer active={playing} />
          </View>
        </>
      ) : null}
      <Text variant="overline" style={styles.section}>
        {t('player.nextUp')}
      </Text>
      {upcoming.length === 0 ? (
        <Text variant="body" style={styles.empty}>
          {t('player.queueEmpty')}
        </Text>
      ) : (
        upcoming.map((item, i) => {
          const qi = index + 1 + i;
          return (
            <View key={item.key} style={styles.row}>
              <PressableScale
                style={styles.rowMain}
                onPress={() => void skipTo(qi)}
                accessibilityLabel={t('a11y.trackRow', {
                  title: item.title,
                  artist: joinArtists(item.artists),
                })}
              >
                <Cover uri={item.coverUrl} size={44} radius={6} />
                <View style={styles.meta}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text variant="caption" numberOfLines={1}>
                    {joinArtists(item.artists)}
                  </Text>
                </View>
              </PressableScale>
              <IconButton
                icon="chevron-up"
                label={`${item.title}: ↑`}
                size={18}
                color={colors.textSecondary}
                disabled={i === 0}
                onPress={() => void moveInQueue(qi, qi - 1)}
              />
              <IconButton
                icon="remove-circle-outline"
                label={t('trackMenu.removeFromQueue')}
                size={22}
                color={colors.textSecondary}
                onPress={() => void removeFromQueue(qi)}
              />
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 12 },
  title: { paddingHorizontal: 20, paddingBottom: 4 },
  section: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 20,
    paddingRight: 8,
    minHeight: 60,
  },
  current: { gap: 12, paddingRight: 20 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  meta: { flex: 1, gap: 2, paddingRight: 8 },
  empty: { paddingHorizontal: 20 },
});
