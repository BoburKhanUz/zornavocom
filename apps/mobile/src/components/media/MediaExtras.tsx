import type { RingtoneSummary } from '@zornavo/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { api } from '@/api';
import { Icon } from '@/components/ui/Icon';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { colors, radius } from '@/theme';
import { RingtoneSheet } from './RingtoneSheet';
import { VideoCard, VideoShelf } from './VideoCard';

export function useMediaExtras(kind: 'track' | 'artist', id: string | undefined) {
  const videos = useQuery({
    queryKey: [kind, id, 'videos'],
    queryFn: () => (kind === 'track' ? api.videos.forTrack(id!) : api.videos.forArtist(id!)),
    enabled: Boolean(id),
    staleTime: 5 * 60_000,
  });
  const ringtones = useQuery({
    queryKey: [kind, id, 'ringtones'],
    queryFn: () => (kind === 'track' ? api.ringtones.forTrack(id!) : api.ringtones.forArtist(id!)),
    enabled: Boolean(id),
    staleTime: 5 * 60_000,
  });
  return { videos: videos.data ?? [], ringtones: ringtones.data ?? [] };
}

function RingtoneChip({
  r,
  onPress,
  full,
}: {
  r: RingtoneSummary;
  onPress: () => void;
  full?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, full ? styles.chipFull : styles.chipCompact]}
      accessibilityRole="button"
      accessibilityLabel={t('ringtone.downloadNamed', { title: r.title })}
      testID={`ringtone-${r.id}`}
    >
      <Icon name="notifications-outline" size={18} color={colors.accent} />
      <View style={styles.chipText}>
        <Text variant="label" numberOfLines={1}>
          {r.title}
        </Text>
        <Text variant="caption">{t('ringtone.seconds', { sec: r.durationSec })}</Text>
      </View>
      <Icon name="download-outline" size={20} color={colors.text} />
    </Pressable>
  );
}

/** Artist sahifasi: kliplar qatori + ringtonlar ro'yxati. */
export function ArtistMediaExtras({ artistId }: { artistId: string }) {
  const { t } = useTranslation();
  const { videos, ringtones } = useMediaExtras('artist', artistId);
  const [open, setOpen] = useState<RingtoneSummary | null>(null);
  return (
    <>
      <VideoShelf title={t('media.videos')} videos={videos} />
      {ringtones.length > 0 ? (
        <>
          <SectionHeader title={t('media.ringtones')} />
          <View style={styles.list}>
            {ringtones.map((r) => (
              <RingtoneChip key={r.id} r={r} full onPress={() => setOpen(r)} />
            ))}
          </View>
        </>
      ) : null}
      <RingtoneSheet ringtone={open} onClose={() => setOpen(null)} />
    </>
  );
}

/** Trek ekrani (matn tepasida): ixcham gorizontal qator — klip kartalari va rington tugmalari. */
export function TrackMediaStrip({ trackId }: { trackId: string }) {
  const { videos, ringtones } = useMediaExtras('track', trackId);
  const [open, setOpen] = useState<RingtoneSummary | null>(null);
  const items = [
    ...videos.map((v) => ({ kind: 'video' as const, v })),
    ...ringtones.map((r) => ({ kind: 'ringtone' as const, r })),
  ];
  if (!items.length) return null;
  return (
    <>
      <FlatList
        horizontal
        data={items}
        keyExtractor={(it) => (it.kind === 'video' ? it.v.id : it.r.id)}
        renderItem={({ item }) =>
          item.kind === 'video' ? (
            <VideoCard video={item.v} width={168} />
          ) : (
            <RingtoneChip r={item.r} onPress={() => setOpen(item.r)} />
          )
        }
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.strip}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        style={styles.stripWrap}
      />
      <RingtoneSheet ringtone={open} onClose={() => setOpen(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 16, gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  chipCompact: { maxWidth: 280, alignSelf: 'flex-start' },
  chipFull: { alignSelf: 'stretch' },
  chipText: { flexShrink: 1, flex: 1 },
  strip: { paddingHorizontal: 16, alignItems: 'flex-start' },
  stripWrap: { flexGrow: 0, marginBottom: 8 },
  sep: { width: 12 },
});
