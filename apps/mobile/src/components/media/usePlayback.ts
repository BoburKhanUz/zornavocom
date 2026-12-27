import type { VideoPlayback, VideoSummary } from '@zornavo/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { api } from '@/api';
import { isApiError } from '@/api/errors';
import { playerStore } from '@/player';
import { useAuth } from '@/stores/auth';

export type PlaybackState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; playback: VideoPlayback; adDone: boolean }
  | { kind: 'error'; code: 'notReady' | 'error' };

/** Pre-roll kerakmi: faqat HLS klip va server `ad` bergan bo'lsa (YouTube — hech qachon). */
export const needsPreroll = (p: VideoPlayback) => p.kind === 'hls' && Boolean(p.ad);

/** Ijro holati: kirmagan bo'lsa — kirish ekrani; musiqa pleyeri to'xtatiladi; `POST /videos/:id/play` (+ pre-roll). */
export function useVideoPlayback(video: VideoSummary) {
  const authed = useAuth((s) => Boolean(s.user));
  const [state, setState] = useState<PlaybackState>({ kind: 'idle' });
  const start = async () => {
    if (!authed) {
      router.push('/login');
      return;
    }
    setState({ kind: 'loading' });
    void playerStore.getState().pause();
    try {
      const playback = await api.videos.play(video.id);
      setState({ kind: 'ready', playback, adDone: !needsPreroll(playback) });
    } catch (e) {
      setState({
        kind: 'error',
        code: isApiError(e) && e.code === 'VIDEO_NOT_READY' ? 'notReady' : 'error',
      });
    }
  };
  const fail = () => setState({ kind: 'error', code: 'error' });
  const adFinished = () => setState((s) => (s.kind === 'ready' ? { ...s, adDone: true } : s));
  return { authed, state, start, fail, adFinished };
}

export const reportView = (id: string, sec: number) =>
  void api.videos.reportView(id, sec).catch(() => undefined);
