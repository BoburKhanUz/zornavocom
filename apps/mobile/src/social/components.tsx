import type { ClientGenre, ClientPlaylistSummary, TrackSummary } from '@zornavo/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { AlbumCard, HorizontalList } from '@/components/Cards';
import { Cover } from '@/components/ui/Cover';
import { Icon, type IconName } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { CardRowSkeleton } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { useFlag } from '@/features/listener/clientConfig';
import { playTracks } from '@/features/playback';
import { useVisibleTracks } from '@/features/useVisibleTracks';
import { joinArtists } from '@/lib/format';
import { useFontScale } from '@/lib/qaFontScale';
import { personalRecsOn, useAuth } from '@/stores/auth';
import { colors, radius } from '@/theme';
import { useDiscoverWeekly, useMoods, useRecommendations } from './hooks';
import { useSocialT } from './i18n';

/** Yoqish/o'chirish tugmasi (Saqlash, Obuna bo'lish): holat `accessibilityState.selected` orqali. */
export function ToggleChip({
  on,
  onPress,
  labelOn,
  labelOff,
  icon,
  busy,
}: {
  on: boolean;
  onPress: () => void;
  labelOn: string;
  labelOff: string;
  icon?: { on: IconName; off: IconName };
  busy?: boolean;
}) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={busy}
      hitSlop={{ top: 4, bottom: 4 }}
      style={[styles.chip, on ? styles.chipOn : null, busy ? styles.busy : null]}
      accessibilityRole="button"
      accessibilityState={{ selected: on, busy }}
      accessibilityLabel={on ? labelOn : labelOff}
    >
      {icon ? (
        <Icon name={on ? icon.on : icon.off} size={16} color={on ? colors.accent : colors.text} />
      ) : null}
      <Text variant="label" color={on ? colors.accent : colors.text}>
        {on ? labelOn : labelOff}
      </Text>
    </PressableScale>
  );
}

export function MoodTile({ mood, width }: { mood: ClientGenre; width: number }) {
  const { t } = useSocialT();
  return (
    <PressableScale
      onPress={() => router.push(`/mood/${mood.id}`)}
      accessibilityRole="link"
      accessibilityLabel={`${t('moodLabel')}: ${mood.name}`}
      style={{ width }}
    >
      <LinearGradient
        colors={mood.colors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.mood, { width, height: width * 0.56 }]}
      >
        <Text variant="subheading" numberOfLines={2} maxFontSizeMultiplier={1.2}>
          {mood.name}
        </Text>
      </LinearGradient>
    </PressableScale>
  );
}

export function PlaylistTile({ p, size }: { p: ClientPlaylistSummary; size: number }) {
  const { t } = useSocialT();
  return (
    <PressableScale
      style={{ width: size }}
      onPress={() => router.push(`/collection/${p.id}`)}
      accessibilityRole="link"
      accessibilityLabel={p.title}
    >
      <Cover uri={p.coverUrl} size={size} radius={8} />
      <Text variant="label" numberOfLines={1} style={styles.tileTitle}>
        {p.title}
      </Text>
      <Text variant="caption" numberOfLines={1}>
        {p.owner?.displayName ?? t('publicPlaylists')}
      </Text>
    </PressableScale>
  );
}

function TrackShelf({
  tracks,
  source,
  size,
}: {
  tracks: TrackSummary[];
  source: string;
  size: number;
}) {
  const visible = useVisibleTracks(tracks);
  return (
    <HorizontalList
      data={visible}
      keyOf={(x) => x.id}
      renderItem={(tr) => (
        <PressableScale
          style={{ width: size }}
          onPress={() => void playTracks(visible, visible.indexOf(tr), { source })}
          accessibilityLabel={`${tr.title}, ${joinArtists(tr.artists)}`}
        >
          <Cover uri={tr.coverUrl} size={size} radius={8} />
          <Text variant="label" numberOfLines={1} style={styles.tileTitle}>
            {tr.title}
          </Text>
          <Text variant="caption" numberOfLines={1}>
            {joinArtists(tr.artists)}
          </Text>
        </PressableScale>
      )}
    />
  );
}

export function DiscoverWeeklyCard() {
  const { width } = useWindowDimensions();
  const fontScale = useFontScale();
  const { t } = useSocialT();
  const q = useDiscoverWeekly();
  if (!q.data || q.data.tracks.length === 0) return null;
  // Tor ekran + katta shriftda muqovalar kamayadi: sarlavha so'z o'rtasidan bo'linmasin.
  const covers = q.data.tracks.slice(0, width / fontScale < 300 ? 1 : 3);
  return (
    <PressableScale
      onPress={() => router.push('/discover-weekly')}
      accessibilityRole="link"
      accessibilityLabel={`${t('discoverWeekly')}. ${t('discoverWeeklyHint')}`}
      style={styles.dwWrap}
      scaleTo={0.985}
    >
      <LinearGradient
        colors={['#312e81', '#1e1b4b', '#09090b']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.dw}
      >
        <View style={styles.dwText}>
          <Text variant="overline" color={colors.accent}>
            {t('madeForYou')}
          </Text>
          <Text variant="heading">{t('discoverWeekly')}</Text>
          <Text variant="caption" numberOfLines={2}>
            {t('discoverWeeklyHint')}
          </Text>
        </View>
        <View style={styles.dwCovers} pointerEvents="none">
          {covers.map((tr, i) => (
            <View
              key={tr.id}
              style={[styles.dwCover, { marginLeft: i === 0 ? 0 : -28, zIndex: 3 - i }]}
            >
              <Cover uri={tr.coverUrl} size={64} radius={radius.sm} />
            </View>
          ))}
        </View>
      </LinearGradient>
    </PressableScale>
  );
}

/** Bosh sahifa: shaxsiy tavsiyalar (faqat kirganda), haftalik kashfiyot va kayfiyatlar. */
/** `part` — admin tartibida tavsiyalar va kayfiyatlar alohida joyda turishi mumkin; berilmasa ikkalasi ketma-ket. */
export function HomeSocialSections({
  cardSize,
  width,
  part,
}: {
  cardSize: number;
  width: number;
  part?: 'recommendations' | 'moods';
}) {
  const { t } = useSocialT();
  const authed = useAuth((s) => s.status === 'authed');
  const personal = useAuth((s) => personalRecsOn(s.user));
  const rec = useRecommendations();
  const moodsOn = useFlag('listener.moods') && part !== 'recommendations';
  const moods = useMoods(moodsOn);
  const moodsBlock =
    moodsOn && moods.data && moods.data.length > 0 ? (
      <>
        <SectionHeader title={t('moods')} />
        <HorizontalList
          data={moods.data}
          keyOf={(m) => m.id}
          renderItem={(m) => <MoodTile mood={m} width={Math.min(width * 0.42, 200)} />}
        />
      </>
    ) : null;
  if (part === 'moods') return moodsBlock;
  return (
    <>
      {authed && personal ? <DiscoverWeeklyCard /> : null}
      {authed && rec.isPending ? <CardRowSkeleton /> : null}
      {rec.data && rec.data.forYou.length > 0 ? (
        <>
          <SectionHeader title={t('madeForYou')} />
          <TrackShelf tracks={rec.data.forYou} source={t('madeForYou')} size={cardSize} />
        </>
      ) : null}
      {rec.data?.becauseYouListened.map((b) => (
        <View key={b.seed.id}>
          <SectionHeader title={t('becauseYouListened', { title: b.seed.title })} />
          <TrackShelf
            tracks={b.tracks}
            source={t('becauseYouListened', { title: b.seed.title })}
            size={cardSize}
          />
        </View>
      ))}
      {rec.data && rec.data.newFromFollowed.length > 0 ? (
        <>
          <SectionHeader title={t('newFromFollowed')} />
          <HorizontalList
            data={rec.data.newFromFollowed}
            keyOf={(a) => a.id}
            renderItem={(a) => <AlbumCard album={a} size={cardSize} />}
          />
        </>
      ) : null}
      {moodsBlock}
    </>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  chipOn: { borderColor: colors.accent },
  busy: { opacity: 0.6 },
  mood: { borderRadius: radius.md, padding: 12, justifyContent: 'flex-end' },
  tileTitle: { marginTop: 8 },
  dwWrap: { marginHorizontal: 16, marginTop: 24 },
  dw: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radius.lg,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  dwText: { flex: 1, gap: 4 },
  dwCovers: { flexDirection: 'row' },
  dwCover: { shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 8, elevation: 6 },
});
