import type { VideoSummary } from '@zornavo/shared';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { FlatList, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { formatCount, formatDuration, joinArtists } from '@/lib/format';
import { colors, radius } from '@/theme';

export const VIDEO_CARD_WIDTH = 248;

/** 16:9 muqova (rasm bo'lmasa — belgi). */
export function VideoThumb({
  uri,
  width,
  style,
}: {
  uri: string | null;
  width: number | '100%';
  style?: object;
}) {
  return (
    <View style={[styles.thumb, { width }, style]}>
      {uri ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={150}
          cachePolicy="memory-disk"
        />
      ) : (
        <Icon name="film-outline" size={28} color={colors.textMuted} />
      )}
    </View>
  );
}

export function VideoCard({
  video,
  width = VIDEO_CARD_WIDTH,
}: {
  video: VideoSummary;
  width?: number;
}) {
  const { t, i18n } = useTranslation();
  return (
    <PressableScale
      style={{ width }}
      onPress={() => router.push(`/video/${video.id}`)}
      accessibilityRole="link"
      accessibilityLabel={t('media.play', { title: video.title })}
      testID={`video-card-${video.id}`}
    >
      <View>
        <VideoThumb uri={video.thumbnailUrl} width={width} />
        <View style={styles.playBadge}>
          <Icon name="play" size={18} color={colors.onAccent} />
        </View>
        {video.durationSec ? (
          <View style={styles.duration}>
            <Text variant="caption" style={styles.durationText}>
              {formatDuration(video.durationSec)}
            </Text>
          </View>
        ) : null}
      </View>
      <Text variant="label" numberOfLines={2} style={styles.title}>
        {video.title}
      </Text>
      <Text variant="caption" numberOfLines={1}>
        {`${joinArtists(video.artists)} · ${t('media.views', { count: formatCount(video.viewCount, i18n.language) })}`}
      </Text>
    </PressableScale>
  );
}

/** Sarlavha + gorizontal kliplar qatori (bo'sh bo'lsa hech narsa). */
export function VideoShelf({ title, videos }: { title: string; videos: VideoSummary[] }) {
  if (!videos.length) return null;
  return (
    <>
      <SectionHeader title={title} />
      <FlatList
        horizontal
        data={videos}
        keyExtractor={(v) => v.id}
        renderItem={({ item }) => <VideoCard video={item} />}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
      />
    </>
  );
}

const styles = StyleSheet.create({
  thumb: {
    aspectRatio: 16 / 9,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBadge: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  duration: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
  },
  durationText: { color: '#fff', fontVariant: ['tabular-nums'] },
  title: { marginTop: 8, marginBottom: 2 },
  list: { paddingHorizontal: 16 },
  sep: { width: 14 },
});
