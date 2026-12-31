import type { VideoSummary } from '@zornavo/shared';
import { useEvent } from 'expo';
import * as WebBrowser from 'expo-web-browser';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { createViewTracker, isAllowedEmbedUrl, viewThresholdSec } from '@/lib/media';
import { orientationPolicy } from '@/lib/orientation';
import { SHARE_ORIGIN } from '@/social/share';
import { reportView, useVideoPlayback } from './usePlayback';
import { VideoAdOverlay } from './VideoAdOverlay';
import { VideoPoster } from './VideoPoster';
import { YoutubeNotice } from './YoutubeNotice';

/** HLS (imzolangan master): expo-video; fon ijrosi va PiP faqat Premium (`backgroundPlay`). */
function HlsPlayer({
  video,
  url,
  background,
  onError,
}: {
  video: VideoSummary;
  url: string;
  background: boolean;
  onError: () => void;
}) {
  const player = useVideoPlayer({ uri: url, contentType: 'hls' }, (p) => {
    p.timeUpdateEventInterval = 1;
    p.staysActiveInBackground = background;
    p.play();
  });
  const tracker = useRef(
    createViewTracker(viewThresholdSec(video.durationSec), (s) => reportView(video.id, s)),
  );
  const time = useEvent(player, 'timeUpdate');
  const status = useEvent(player, 'statusChange');
  useEffect(() => {
    if (time) tracker.current.tick(time.currentTime);
  }, [time]);
  useEffect(() => {
    if (status?.status === 'error') onError();
  }, [status, onError]);
  // To'liq ekranda turib sahifadan chiqilsa (orqaga, deep link) telefon portret qulfiga qaytadi.
  useEffect(() => () => orientationPolicy.setMediaFullscreen(false), []);
  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      nativeControls
      allowsPictureInPicture={background}
      contentFit="contain"
      // Telefon portretga qulflangan; klipni to'liq ekranda yonboshlab ko'rish mumkin (docs/DECISIONS.md).
      fullscreenOptions={{ enable: true, orientation: 'default' }}
      onFullscreenEnter={() => orientationPolicy.setMediaFullscreen(true)}
      onFullscreenExit={() => orientationPolicy.setMediaFullscreen(false)}
    />
  );
}

/** YouTube: youtube-nocookie embed WebView ichida; boshqa manzillar tizim brauzerida ochiladi. */
function YoutubePlayer({ video, embedUrl }: { video: VideoSummary; embedUrl: string }) {
  useEffect(() => {
    // iframe vaqtini o'qib bo'lmaydi — ochiq turgan vaqt bo'yicha taxminiy hisob (server qayta tekshiradi).
    const sec = viewThresholdSec(video.durationSec);
    const timer = setTimeout(() => reportView(video.id, sec), sec * 1000);
    return () => clearTimeout(timer);
  }, [video.id, video.durationSec]);
  return (
    <WebView
      // Referer'siz YouTube "Error 153" qaytaradi (joylashtirgan sayt/ilova ko'rsatilishi shart).
      source={{
        uri: `${embedUrl}?autoplay=1&playsinline=1&rel=0&modestbranding=1`,
        headers: { Referer: `${SHARE_ORIGIN}/` },
      }}
      onShouldStartLoadWithRequest={(r) => {
        if (isAllowedEmbedUrl(r.url)) return true;
        if (r.url.startsWith('https://')) void WebBrowser.openBrowserAsync(r.url);
        return false;
      }}
      allowsInlineMediaPlayback
      allowsFullscreenVideo
      mediaPlaybackRequiresUserAction={false}
      javaScriptEnabled
      allowFileAccess={false}
      setSupportMultipleWindows={false}
      style={styles.web}
    />
  );
}

export function VideoPlayerView({ video }: { video: VideoSummary }) {
  const { authed, state, start, cancel, fail, adFinished } = useVideoPlayback(video);
  const pb = state.kind === 'ready' ? state.playback : null;
  const preroll = state.kind === 'ready' && !state.adDone && pb?.kind === 'hls' ? pb.ad : null;
  if (state.kind === 'notice')
    return <YoutubeNotice onContinue={() => void start(true)} onCancel={cancel} />;
  return (
    <View style={styles.box}>
      {preroll ? <VideoAdOverlay ad={preroll} onDone={adFinished} /> : null}
      {pb?.kind === 'hls' && !preroll ? (
        <HlsPlayer video={video} url={pb.url} background={pb.backgroundPlay} onError={fail} />
      ) : null}
      {pb?.kind === 'youtube' ? <YoutubePlayer video={video} embedUrl={pb.embedUrl} /> : null}
      {!pb ? (
        <VideoPoster video={video} state={state} authed={authed} onStart={() => void start()} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', overflow: 'hidden' },
  web: { flex: 1, backgroundColor: '#000' },
});
