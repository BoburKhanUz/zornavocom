import type { VideoDetail } from '@zornavo/shared';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { api } from '@/api';
import { useChromeInset } from '@/components/chrome/useChromeInset';
import { DetailError } from '@/components/DetailSkeleton';
import { VideoCard } from '@/components/media/VideoCard';
import { VideoPlayerView } from '@/components/media/VideoPlayerView';
import { Button } from '@/components/ui/Button';
import { ExplicitBadge } from '@/components/ui/ExplicitBadge';
import { IconButton } from '@/components/ui/IconButton';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Skeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { formatCount, joinArtists } from '@/lib/format';
import { colors } from '@/theme';

function Info({ v }: { v: VideoDetail }) {
  const { t, i18n } = useTranslation();
  return (
    <View style={styles.info}>
      <Text variant="overline">{t(`mediaTypes.${v.type}`)}</Text>
      <Text variant="heading" accessibilityRole="header">
        {v.title}
      </Text>
      <View style={styles.row}>
        {v.explicit ? <ExplicitBadge /> : null}
        <Text variant="caption" numberOfLines={1} style={styles.flex}>
          {[
            joinArtists(v.artists),
            t('media.views', { count: formatCount(v.viewCount, i18n.language) }),
            v.publishedAt?.slice(0, 4),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
      <View style={styles.actions}>
        {v.track ? (
          <Button
            title={t('media.openTrack')}
            icon="musical-notes-outline"
            kind="secondary"
            size="sm"
            onPress={() => router.push(`/track/${v.track!.id}`)}
          />
        ) : null}
        {v.artists[0] ? (
          <Button
            title={v.artists[0].name}
            icon="person-outline"
            kind="ghost"
            size="sm"
            onPress={() => router.push(`/artist/${v.artists[0]!.id}`)}
          />
        ) : null}
      </View>
      {v.description ? (
        <>
          <Text variant="label" style={styles.descTitle}>
            {t('media.description')}
          </Text>
          <Text variant="body">{v.description}</Text>
        </>
      ) : null}
      {v.source === 'upload' ? (
        <Text variant="caption" style={styles.note}>
          {t('media.backgroundPremium')}
        </Text>
      ) : (
        <Text variant="caption" style={styles.note}>
          {t('media.youtube')}
        </Text>
      )}
    </View>
  );
}

/** Klip ekrani: pleyer (HLS / YouTube), ma'lumot, shu artistning boshqa kliplari. */
export default function VideoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const bottom = useChromeInset();
  const q = useQuery({
    queryKey: ['video', id],
    queryFn: () => api.videos.get(id),
    enabled: Boolean(id),
  });
  const artistId = q.data?.artists[0]?.id;
  const more = useQuery({
    queryKey: ['artist', artistId, 'videos'],
    queryFn: () => api.videos.forArtist(artistId!),
    enabled: Boolean(artistId),
  });
  const others = (more.data ?? []).filter((v) => v.id !== q.data?.id);

  if (q.isError) return <DetailError error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <IconButton
          icon="chevron-back"
          label={t('common.back')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
        <Text variant="overline" style={styles.topTitle}>
          {t('media.video')}
        </Text>
        <View style={styles.spacer} />
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: bottom + 16 }}>
        {q.isPending ? (
          <>
            <Skeleton width="100%" height={220} />
            <View style={styles.info}>
              <Skeleton width="70%" height={24} />
              <Skeleton width="40%" height={16} />
            </View>
          </>
        ) : (
          <>
            <VideoPlayerView key={q.data.id} video={q.data} />
            <Info v={q.data} />
            {others.length > 0 ? (
              <>
                <SectionHeader title={t('media.more')} />
                <View style={styles.more}>
                  {others.map((v) => (
                    <VideoCard key={v.id} video={v} width={Math.min(320, width - 32)} />
                  ))}
                </View>
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 52 },
  topTitle: { flex: 1, textAlign: 'center' },
  spacer: { width: 44 },
  info: { padding: 16, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  descTitle: { marginTop: 12 },
  note: { marginTop: 12, color: colors.textMuted },
  more: { paddingHorizontal: 16, gap: 18, flexDirection: 'row', flexWrap: 'wrap' },
});
