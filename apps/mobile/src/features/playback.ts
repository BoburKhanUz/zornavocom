import type { TrackSummary } from '@zornavo/shared';
import { router } from 'expo-router';
import { adController } from '@/ads';
import { api } from '@/api';
import { i18n } from '@/i18n';
import { filterExplicit } from '@/lib/explicit';
import { logger } from '@/lib/logger';
import { getOfflineStore } from '@/lib/offline';
import { playerStore } from '@/player';
import { useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/toast';

type WithUrl = TrackSummary & { url: string };

/** Yuklab olingan va litsenziyasi amal qilayotgan trek — qurilmadagi shifrlangan nusxadan; aks holda stream. */
async function resolveUrl(trackId: string): Promise<string> {
  const store = getOfflineStore();
  if (store?.has(trackId) && store.isLicenseValid(trackId)) {
    try {
      return await store.openForPlayback(trackId);
    } catch (e) {
      logger.warn('offline open failed, falling back to stream', e);
    }
  }
  return (await api.catalog.stream(trackId)).url;
}

async function resolveUrls(tracks: TrackSummary[]): Promise<WithUrl[]> {
  const urls = await Promise.all(tracks.map((t) => resolveUrl(t.id)));
  return tracks.map((t, i) => ({ ...t, url: urls[i]! }));
}

/** Tinglash faqat kirgan foydalanuvchiga: aks holda kirish ekrani ochiladi va keyin davom etadi. */
function requireAuth(action: () => void): boolean {
  if (useAuth.getState().status === 'authed') return true;
  useAuth.getState().setPendingAction(action);
  router.push('/login');
  return false;
}

export async function playTracks(tracks: TrackSummary[], startIndex = 0, opts: { source?: string; shuffle?: boolean } = {}) {
  const run = () => void playTracks(tracks, startIndex, opts);
  if (!requireAuth(run)) return;
  const hide = useSettings.getState().hideExplicit;
  const start = tracks[startIndex];
  const visible = filterExplicit(tracks, hide);
  if (visible.length === 0) {
    toast({ message: i18n.t('player.explicitHidden') });
    return;
  }
  const idx = start ? Math.max(0, visible.findIndex((t) => t.id === start.id)) : 0;
  try {
    await playerStore.getState().playQueue(await resolveUrls(visible), idx, opts);
  } catch (e) {
    logger.error('playTracks failed', e);
    toast({ message: i18n.t('errors.playback'), tone: 'error' });
  }
}

export async function addToQueue(track: TrackSummary) {
  if (!requireAuth(() => void addToQueue(track))) return;
  const [item] = await resolveUrls([track]);
  await playerStore.getState().addToQueue(item!);
  toast({ message: i18n.t('toast.addedToQueue', { title: track.title }), tone: 'success' });
}

export async function playNext(track: TrackSummary) {
  if (!requireAuth(() => void playNext(track))) return;
  const [item] = await resolveUrls([track]);
  await playerStore.getState().playNext(item!);
  toast({ message: i18n.t('toast.playingNext', { title: track.title }), tone: 'success' });
}

export async function skipNext() {
  // Reklama vaqtida: faqat kreativ ruxsat bergandan keyin o'tkaziladi (skip limiti sarflanmaydi).
  if (adController.store.getState().current) {
    await adController.skip();
    return;
  }
  const ok = await playerStore.getState().next({ userInitiated: true });
  if (!ok && !playerStore.getState().canSkip()) toast({ message: i18n.t('player.skipLimit') });
}
