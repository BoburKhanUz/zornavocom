import { createVideoAdSession, type VideoAd, type VideoAdOutcome } from '@zornavo/shared';
import { useEvent } from 'expo';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { adsApi } from '@/ads/api';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { colors, radius } from '@/theme';

/** Reklama media e'lon qilingan davomiylikdan uzun bo'lsa ham shu chegarada yakunlanadi (ms). */
const OVERRUN_MS = 1_000;

/** Pre-roll havolasi: faqat `isSafeAdClickUrl` dan o'tgan http(s) — ilova ichidagi tizim brauzerida. */
const setPlayerMuted = (p: VideoPlayer, muted: boolean) => {
  p.muted = muted;
};

export const openAdUrl = (url: string) =>
  void WebBrowser.openBrowserAsync(url).catch(() => undefined);

/**
 * Klip oldidan video reklama (expo-video, iOS/Android/web). Mantiq `@zornavo/shared` `createVideoAdSession` da:
 * impression faqat ijro boshlanganda (bir marta), `complete`/`skip` server tekshiradi, havola xavfsiz sxemada.
 * Reklama xato bersa — klip reklamasiz boshlanadi.
 */
export function VideoAdOverlay({
  ad,
  onDone,
}: {
  ad: VideoAd;
  onDone: (outcome: VideoAdOutcome) => void;
}) {
  const { t } = useTranslation();
  const session = useMemo(
    () => createVideoAdSession(ad, { api: adsApi, openUrl: openAdUrl }),
    [ad],
  );
  const [muted, setMuted] = useState(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  const player = useVideoPlayer(
    ad.mediaUrl
      ? { uri: ad.mediaUrl, contentType: /\.m3u8(\?|$)/i.test(ad.mediaUrl) ? 'hls' : 'progressive' }
      : null,
    (p) => p.play(),
  );
  const status = useEvent(player, 'statusChange');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [started, setStarted] = useState(false);
  // Vaqt — o'z taymerimiz bilan (expo-video `timeUpdateEventInterval` webda player bo'shatilgandan keyin ham ishlab qoladi).
  useEffect(() => {
    const id = setInterval(() => {
      try {
        setElapsedMs(player.currentTime * 1000);
      } catch {
        // player bo'shatilgan
      }
    }, 250);
    return () => clearInterval(id);
  }, [player]);

  useEffect(() => {
    if (!ad.mediaUrl) done.current(session.failed(0));
  }, [ad.mediaUrl, session]);
  useEffect(() => {
    // Impression faqat haqiqiy ijro boshlanganda (birinchi `isPlaying`), sessiya takrorni o'zi rad etadi.
    const sub = player.addListener('playingChange', ({ isPlaying }) => {
      if (!isPlaying) return;
      session.started();
      setStarted(true);
    });
    return () => sub.remove();
  }, [player, session]);
  useEffect(() => {
    // Webda `play()` setup paytida (VideoView ulanmasdan) ta'sir qilmaydi — tayyor bo'lganda qayta chaqiramiz.
    if (status?.status === 'readyToPlay' && !player.playing) player.play();
    if (status?.status === 'error') done.current(session.failed(elapsedMs));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- faqat holat o'zgarganda
  }, [status, session]);
  useEffect(() => {
    const sub = player.addListener('playToEnd', () =>
      done.current(session.ended(player.currentTime * 1000)),
    );
    return () => sub.remove();
  }, [player, session]);
  useEffect(() => {
    if (started && ad.durationMs && elapsedMs >= ad.durationMs + OVERRUN_MS)
      done.current(session.ended(elapsedMs));
  }, [elapsedMs, started, ad.durationMs, session]);

  const clock = session.clock(elapsedMs);
  const skippable = ad.skippableAfterMs !== null;
  const pct = ad.durationMs ? Math.min(100, (elapsedMs / ad.durationMs) * 100) : 0;

  return (
    <View
      style={StyleSheet.absoluteFill}
      accessibilityLabel={t('ads.videoRegion')}
      testID="video-ad"
    >
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        nativeControls={false}
        contentFit="contain"
        accessible={false}
      />
      <View style={styles.top} pointerEvents="box-none">
        <View style={styles.row}>
          <View style={styles.badge}>
            <Text variant="caption" style={styles.badgeText}>
              {t('ads.label')}
            </Text>
          </View>
          {started && clock.remainingSec !== null ? (
            <Text variant="caption" style={styles.white}>
              {t('ads.endsIn', { seconds: clock.remainingSec })}
            </Text>
          ) : null}
        </View>
        <PressableScale
          onPress={() => {
            setPlayerMuted(player, !muted);
            setMuted(!muted);
          }}
          accessibilityLabel={muted ? t('ads.unmute') : t('ads.mute')}
          accessibilityState={{ checked: muted }}
          style={styles.round}
          hitSlop={6}
        >
          <Icon name={muted ? 'volume-mute' : 'volume-high'} size={20} color="#fff" />
        </PressableScale>
      </View>
      <View style={styles.bottom} pointerEvents="box-none">
        <View style={styles.cta}>
          {session.clickUrl ? (
            <PressableScale
              onPress={() => {
                player.pause();
                void session.click();
              }}
              accessibilityRole="link"
              accessibilityLabel={
                ad.title ? `${t('ads.learnMore')}: ${ad.title}` : t('ads.learnMore')
              }
              style={styles.learn}
            >
              <Text variant="label" style={styles.learnText}>
                {t('ads.learnMore')}
              </Text>
              <Icon name="open-outline" size={16} color={colors.onAccent} />
            </PressableScale>
          ) : null}
          <PressableScale
            onPress={() => router.push('/premium')}
            accessibilityRole="link"
            hitSlop={8}
          >
            <Text variant="caption" style={styles.accent} numberOfLines={1}>
              {t('ads.removeVideoAds')}
            </Text>
          </PressableScale>
        </View>
        {skippable ? (
          <PressableScale
            onPress={() => {
              if (session.skip(elapsedMs)) done.current('skipped');
            }}
            disabled={!clock.canSkip}
            accessibilityLabel={
              clock.canSkip ? t('ads.skipAd') : t('ads.skipIn', { seconds: clock.skipInSec })
            }
            accessibilityState={{ disabled: !clock.canSkip }}
            style={[styles.skip, !clock.canSkip && styles.skipWaiting]}
            testID="video-ad-skip"
          >
            <Text variant="label" style={styles.white}>
              {clock.canSkip ? t('ads.skip') : t('ads.skipIn', { seconds: clock.skipInSec })}
            </Text>
            {clock.canSkip ? <Icon name="play-skip-forward" size={16} color="#fff" /> : null}
          </PressableScale>
        ) : null}
      </View>
      <View style={styles.track} accessible={false}>
        <View style={[styles.progress, { width: `${pct}%` }]} />
      </View>
      <Text accessibilityLiveRegion="polite" style={styles.srOnly}>
        {clock.canSkip && skippable ? t('ads.skipNow') : started ? t('ads.label') : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  badge: {
    backgroundColor: colors.accent,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeText: { color: colors.onAccent, fontFamily: 'Inter_700Bold' },
  white: { color: '#fff' },
  accent: { color: colors.accent },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  bottom: {
    position: 'absolute',
    bottom: 4,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
    padding: 10,
  },
  cta: { flexShrink: 1, gap: 6 },
  learn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    backgroundColor: colors.accent,
  },
  learnText: { color: colors.onAccent },
  skip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  skipWaiting: { opacity: 0.85 },
  track: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: 'rgba(255,255,255,0.15)',
  },
  progress: { height: 3, backgroundColor: colors.accent },
  srOnly: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
});
