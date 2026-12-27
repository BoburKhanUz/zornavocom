import type { TrackSummary } from '@zornavo/shared';
import { router } from 'expo-router';
import { adController } from '@/ads';
import { i18n } from '@/i18n';
import { filterExplicit } from '@/lib/explicit';
import { logger } from '@/lib/logger';
import { getOfflineStore } from '@/lib/offline';
import { offlinePlaceholder } from '@/lib/offline/playbackWindow';
import { pendingStreamUrl } from '@/lib/streamUrls';
import { playerStore } from '@/player';
import type { PlayQueueOptions } from '@/player/store';
import { useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/toast';

type WithUrl = TrackSummary & { url: string; gainDb?: number | null };

/**
 * Navbat elementlari uchun ijro belgilari (havola hali olinmaydi):
 *  - yuklab olingan va litsenziyasi amal qilayotgan trek — `zornavo-offline:<id>`: shifrsiz nusxa faqat ijro oynasiga
 *    (joriy + keyingi) kirganda ochiladi (`player` prepare + `features/offlinePlayback.ts`);
 *  - qolganlari — `zornavo-stream:<id>`: imzolangan CDN havolasi (qisqa muddatli) faqat kerak bo'lganda olinadi —
 *    trekka o'tishdan oldin va oynaga kirganda (`player` prepare + `features/streamRefresh.ts`), `gainDb` bilan.
 * Shu tufayli uzun navbatda havolalar eskirmaydi va har trek uchun oldindan `stream` so'ralmaydi.
 */
function placeholderFor(trackId: string): string {
  const store = getOfflineStore();
  if (store?.has(trackId) && store.isLicenseValid(trackId)) return offlinePlaceholder(trackId);
  return pendingStreamUrl(trackId);
}

export async function resolveUrls(tracks: TrackSummary[]): Promise<WithUrl[]> {
  return tracks.map((t) => ({ ...t, url: placeholderFor(t.id) }));
}

/** Tinglash faqat kirgan foydalanuvchiga: aks holda kirish ekrani ochiladi va keyin davom etadi. */
function requireAuth(action: () => void): boolean {
  if (useAuth.getState().status === 'authed') return true;
  useAuth.getState().setPendingAction(action);
  router.push('/login');
  return false;
}

export async function playTracks(
  tracks: TrackSummary[],
  startIndex = 0,
  opts: PlayQueueOptions = {},
) {
  const run = () => void playTracks(tracks, startIndex, opts);
  if (!requireAuth(run)) return;
  const hide = useSettings.getState().hideExplicit;
  const start = tracks[startIndex];
  const visible = filterExplicit(tracks, hide);
  if (visible.length === 0) {
    toast({ message: i18n.t('player.explicitHidden') });
    return;
  }
  const idx = start
    ? Math.max(
        0,
        visible.findIndex((t) => t.id === start.id),
      )
    : 0;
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

/** Limit tugasa xabarni `useSkipDeniedToast` (store `skipDenied`) ko'rsatadi — pleyer, mini-pleyer va qulf ekrani uchun bitta joy. */
export async function skipNext() {
  // Reklama vaqtida: faqat kreativ ruxsat bergandan keyin o'tkaziladi (skip limiti sarflanmaydi).
  if (adController.store.getState().current) {
    await adController.skip();
    return false;
  }
  return playerStore.getState().next({ userInitiated: true });
}
