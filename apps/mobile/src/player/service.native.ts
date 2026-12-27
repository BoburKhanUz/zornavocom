import TrackPlayer, { Event } from 'react-native-track-player';

/**
 * Playback service: lock screen, bildirishnoma, Bluetooth va quloqchin tugmalari.
 * Android'da ilova yopiq bo'lsa ham (headless JS) ishlaydi, shuning uchun store'ni shu yerda import qilamiz.
 */
export function registerPlaybackService() {
  TrackPlayer.registerPlaybackService(() => async () => {
    const { playerStore } = await import('./index');
    const dispatch = (
      action: 'play' | 'pause' | 'next' | 'previous' | 'stop' | 'seek',
      position?: number,
    ) => playerStore.getState().handleEngineEvent({ type: 'remote', action, position });

    TrackPlayer.addEventListener(Event.RemotePlay, () => dispatch('play'));
    TrackPlayer.addEventListener(Event.RemotePause, () => dispatch('pause'));
    TrackPlayer.addEventListener(Event.RemoteStop, () => dispatch('stop'));
    TrackPlayer.addEventListener(Event.RemoteNext, () => dispatch('next'));
    TrackPlayer.addEventListener(Event.RemotePrevious, () => dispatch('previous'));
    TrackPlayer.addEventListener(Event.RemoteSeek, ({ position }) => dispatch('seek', position));
    TrackPlayer.addEventListener(Event.RemoteDuck, ({ paused, permanent }) => {
      if (paused || permanent) dispatch('pause');
    });
  });
}
