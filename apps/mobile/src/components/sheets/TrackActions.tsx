import type { TrackSummary } from '@zornavo/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Cover } from '@/components/ui/Cover';
import { AiBadge } from '@/components/ui/AiBadge';
import { ExplicitBadge } from '@/components/ui/ExplicitBadge';
import { Text } from '@/components/ui/Text';
import { useTrack } from '@/api/hooks';
import { useTrackLike } from '@/components/player/useTrackLike';
import { reportHref } from '@/account/api';
import { useAccountT } from '@/account/i18n';
import { addToQueue, playNext } from '@/features/playback';
import { joinArtists } from '@/lib/format';
import { playerStore, usePlayer } from '@/player';
import { useSheet } from '@/stores/sheet';
import { useEffectiveQuality } from '@/features/useQuality';
import { useFlag } from '@/features/listener/clientConfig';
import { getOfflineDownloads, useDownloads } from '@/lib/offline/downloads';
import { useAuth } from '@/stores/auth';
import { useLibrary } from '@/stores/library';
import { usePlayerUi } from '@/stores/playerUi';
import { toast } from '@/stores/toast';
import { colors, radius, noOutline } from '@/theme';
import { useSocialT } from '@/social/i18n';
import { waveNav } from '@/oqim/WaveButton';
import { startWaveWithToast, useWaveAccess } from '@/oqim/waveRuntime';
import { shareTarget } from '@/social/share';
import { SheetRow } from './SheetRow';
import { useOqimAccess } from '@/oqim/access';
import { isOqimState } from '@/oqim/core';
import { useOqimT } from '@/oqim/i18n';
import { runOqimReject } from '@/oqim/OqimActions';

/**
 * Trek amallari menyusi (ro'yxatdagi "⋯", navbat, to'liq pleyer "⋯"). `fromPlayer` — to'liq pleyerdan ochilganda
 * ijro sozlamalari (audio sifati, uyqu taymeri) ham shu yerda.
 */
export function TrackActions({
  track,
  queueIndex,
  fromPlayer,
  onClose,
}: {
  track: TrackSummary;
  queueIndex?: number;
  fromPlayer?: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { t: st } = useSocialT();
  const { t: ta } = useAccountT();
  const { liked, toggle } = useTrackLike(track);
  const [mode, setMode] = useState<'menu' | 'playlist'>('menu');
  const [name, setName] = useState('');
  const playlists = useLibrary((s) => s.playlists);
  const addToPlaylist = useLibrary((s) => s.addToPlaylist);
  const createPlaylist = useLibrary((s) => s.createPlaylist);
  const authed = useAuth((s) => s.status === 'authed');
  const downloaded = useDownloads((s) => s.ids.includes(track.id));
  const downloading = useDownloads((s) => s.busy.includes(track.id));
  const downloadsOn = useFlag('listener.offline_downloads');
  // Bayroq o'chirilsa yangi yuklab olish yashiriladi; yuklanganini o'chirish doim mumkin.
  const offlineAvailable = getOfflineDownloads() !== null && (downloadsOn || downloaded);
  const ot = useOqimT();
  const oqimOn = useFlag('listener.oqim');
  const oqimAccess = useOqimAccess();
  const waveAccess = useWaveAccess();
  const lyricsOn = useFlag('listener.lyrics');
  const hasLyrics = Boolean(useTrack(track.id).data?.lyrics) && lyricsOn;
  const ps = playerStore.getState();
  const openSheet = useSheet((s) => s.open);
  const { quality } = useEffectiveQuality();
  const sleepOn = usePlayer((s) => s.sleepTimerEndsAt !== null || s.sleepAtTrackEnd);
  // "Bu oqimda kamroq" — faqat oqimda hozir ijro etilayotgan trek uchun.
  const currentInOqim = isOqimState(ps) && ps.queue[ps.index]?.id === track.id;

  const go = (href: string) => {
    onClose();
    usePlayerUi.getState().setExpanded(false);
    router.push(href);
  };
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };

  const header = (
    <View style={styles.header}>
      <Cover uri={track.coverUrl} size={52} radius={radius.sm} />
      <View style={styles.headerText}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {track.title}
        </Text>
        <View style={styles.sub}>
          {track.explicit ? <ExplicitBadge /> : null}
          {track.ai ? <AiBadge /> : null}
          <Text variant="caption" numberOfLines={1} style={styles.flex}>
            {joinArtists(track.artists)}
          </Text>
        </View>
      </View>
    </View>
  );

  if (mode === 'playlist') {
    const pick = (id: string, title: string) => {
      addToPlaylist(id, track);
      onClose();
      toast({ message: t('toast.addedToPlaylist', { playlist: title }), tone: 'success' });
    };
    return (
      <ScrollView keyboardShouldPersistTaps="handled">
        {header}
        <Text variant="subheading" style={styles.section}>
          {t('trackMenu.choosePlaylist')}
        </Text>
        <View style={styles.create}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder={t('library.playlistNamePlaceholder')}
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            maxLength={80}
            accessibilityLabel={t('library.playlistName')}
            returnKeyType="done"
          />
          <Button
            title={t('library.createPlaylist')}
            size="sm"
            disabled={!name.trim()}
            onPress={() => {
              const pl = createPlaylist(name);
              toast({ message: t('toast.playlistCreated', { title: pl.title }), tone: 'success' });
              pick(pl.id, pl.title);
            }}
          />
        </View>
        {playlists.map((p) => (
          <SheetRow
            key={p.id}
            icon="musical-notes-outline"
            label={p.title}
            hint={t('library.tracksCount', { count: p.trackIds.length })}
            onPress={() => pick(p.id, p.title)}
          />
        ))}
      </ScrollView>
    );
  }

  return (
    <ScrollView>
      {header}
      <SheetRow
        icon={liked ? 'heart' : 'heart-outline'}
        label={liked ? t('player.unlike') : t('player.like')}
        onPress={run(toggle)}
      />
      <SheetRow
        icon="return-down-forward-outline"
        label={t('trackMenu.playNext')}
        onPress={run(() => void playNext(track))}
      />
      <SheetRow
        icon="list-outline"
        label={t('trackMenu.addToQueue')}
        onPress={run(() => void addToQueue(track))}
      />
      <SheetRow
        icon="add-circle-outline"
        label={t('trackMenu.addToPlaylist')}
        onPress={() => setMode('playlist')}
      />
      <SheetRow
        icon="pulse"
        label={ot('fromTrack')}
        onPress={run(() => void startWaveWithToast({ type: 'track', track }, waveAccess, waveNav))}
      />
      {oqimOn && authed ? (
        <SheetRow
          icon="thumbs-down-outline"
          label={ot('dislike')}
          onPress={run(() => runOqimReject('dislike', oqimAccess.canTune, track.id))}
        />
      ) : null}
      {oqimOn && currentInOqim ? (
        <SheetRow
          icon="remove-circle-outline"
          label={ot('less')}
          onPress={run(() => runOqimReject('less_like_this', oqimAccess.canTune))}
        />
      ) : null}
      {offlineAvailable && authed ? (
        <SheetRow
          icon={downloaded ? 'trash-outline' : 'arrow-down-circle-outline'}
          label={downloaded ? t('downloads.remove') : t('downloads.download')}
          hint={downloading ? '…' : undefined}
          onPress={run(() => {
            if (downloading) return;
            useLibrary.getState().pushTrackCache(track);
            useDownloads
              .getState()
              .toggle(track.id)
              .then(
                (r) =>
                  toast({
                    message:
                      r === 'downloaded'
                        ? t('downloads.done', { title: track.title })
                        : t('downloads.removed'),
                    tone: 'success',
                  }),
                () => toast({ message: t('downloads.failed'), tone: 'error' }),
              );
          })}
        />
      ) : null}
      {track.artists[0] ? (
        <SheetRow
          icon="person-outline"
          label={t('trackMenu.goToArtist')}
          onPress={() => go(`/artist/${track.artists[0]!.id}`)}
        />
      ) : null}
      {track.album ? (
        <SheetRow
          icon="disc-outline"
          label={t('trackMenu.goToAlbum')}
          onPress={() => go(`/album/${track.album!.id}`)}
        />
      ) : null}
      {hasLyrics ? (
        <SheetRow
          icon="document-text-outline"
          label={t('trackMenu.viewLyrics')}
          onPress={() => go(`/track/${track.id}`)}
        />
      ) : null}
      <SheetRow
        icon="chatbubbles-outline"
        label={st('comments')}
        onPress={() => go(`/track/${track.id}?comments=1`)}
      />
      <SheetRow
        icon="share-social-outline"
        label={t('trackMenu.share')}
        onPress={run(
          () =>
            void shareTarget('track', track.id, `${track.title} — ${joinArtists(track.artists)}`),
        )}
      />
      {fromPlayer ? (
        <>
          <SheetRow
            testID="track-action-quality"
            icon="pulse-outline"
            label={t('profile.audioQuality')}
            hint={t(`profile.quality_${quality}`)}
            onPress={() => openSheet({ kind: 'quality' })}
          />
          <SheetRow
            icon={sleepOn ? 'moon' : 'moon-outline'}
            label={t('profile.sleepTimer')}
            onPress={() => openSheet({ kind: 'sleep' })}
          />
        </>
      ) : null}
      <SheetRow
        icon="flag-outline"
        label={ta('report.action')}
        onPress={() => go(reportHref('track', track.id, track.title))}
      />
      {queueIndex !== undefined ? (
        <SheetRow
          icon="remove-circle-outline"
          destructive
          label={t('trackMenu.removeFromQueue')}
          onPress={run(() => void playerStore.getState().removeFromQueue(queueIndex))}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 12,
    marginBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerText: { flex: 1, gap: 3 },
  sub: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  flex: { flex: 1 },
  section: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 8 },
  create: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 20,
    paddingBottom: 8,
    alignItems: 'center',
  },
  input: {
    flex: 1,
    minWidth: 0,
    ...noOutline,
    minHeight: 44,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    color: colors.text,
    paddingHorizontal: 14,
    fontSize: 15,
  },
});
