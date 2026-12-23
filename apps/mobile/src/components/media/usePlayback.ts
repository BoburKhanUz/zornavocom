import type { VideoPlayback, VideoSummary } from '@zornavo/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { api } from '@/api';
import { isApiError } from '@/api/errors';
import { playerStore } from '@/player';
import { useAuth } from '@/stores/auth';

export type PlaybackState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; playback: VideoPlayback } | { kind: 'error'; code: 'notReady' | 'error' };

/** Ijro holati: kirmagan bo'lsa — kirish ekrani; musiqa pleyeri to'xtatiladi; `GET /videos/:id/play`. */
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
      setState({ kind: 'ready', playback: await api.videos.play(video.id) });
    } catch (e) {
      setState({ kind: 'error', code: isApiError(e) && e.code === 'VIDEO_NOT_READY' ? 'notReady' : 'error' });
    }
  };
  const fail = () => setState({ kind: 'error', code: 'error' });
  return { authed, state, start, fail };
}

export const reportView = (id: string, sec: number) => void api.videos.reportView(id, sec).catch(() => undefined);
