import type { VideoSummary } from '@zornavo/shared';
import { useVideoPlayer, VideoView } from 'expo-video';
import { createElement, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { viewThresholdSec } from '@/lib/media';
import { reportView, useVideoPlayback } from './usePlayback';
import { VideoAdOverlay } from './VideoAdOverlay';
import { VideoPoster } from './VideoPoster';
import { YoutubeNotice } from './YoutubeNotice';

/** Veb (expo web): HLS — expo-video (<video>), YouTube — iframe (react-native-webview vebda yo'q). */
function HlsPlayer({ url }: { url: string }) {
  const player = useVideoPlayer({ uri: url, contentType: 'hls' }, (p) => p.play());
  return (
    <VideoView
      player={player}
      style={StyleSheet.absoluteFill}
      nativeControls
      contentFit="contain"
    />
  );
}

export function VideoPlayerView({ video }: { video: VideoSummary }) {
  const { authed, state, start, cancel, adFinished } = useVideoPlayback(video);
  const pb = state.kind === 'ready' ? state.playback : null;
  const preroll = state.kind === 'ready' && !state.adDone && pb?.kind === 'hls' ? pb.ad : null;
  useEffect(() => {
    if (!pb || preroll) return;
    const sec = viewThresholdSec(video.durationSec);
    const timer = setTimeout(() => reportView(video.id, sec), sec * 1000);
    return () => clearTimeout(timer);
  }, [pb, preroll, video.id, video.durationSec]);
  if (state.kind === 'notice')
    return <YoutubeNotice onContinue={() => void start(true)} onCancel={cancel} />;
  return (
    <View style={styles.box}>
      {preroll ? <VideoAdOverlay ad={preroll} onDone={adFinished} /> : null}
      {pb?.kind === 'hls' && !preroll ? <HlsPlayer url={pb.url} /> : null}
      {pb?.kind === 'youtube'
        ? createElement('iframe', {
            src: `${pb.embedUrl}?autoplay=1&rel=0`,
            title: video.title,
            allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
            sandbox: 'allow-scripts allow-same-origin allow-presentation',
            style: { width: '100%', height: '100%', border: 0 },
          })
        : null}
      {!pb ? (
        <VideoPoster video={video} state={state} authed={authed} onStart={() => void start()} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', overflow: 'hidden' },
});
