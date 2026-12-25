/**
 * Offline ijro oynasini pleyerga bog'lash: trek almashganda/navbat o'zgarganda oyna (joriy + keyingi) yangilanadi,
 * oynadan chiqqan shifrsiz nusxalar darhol o'chiriladi; to'xtatilganda (navbat tozalandi) va ilova fonga o'tganda
 * ijro to'xtab turgan bo'lsa — barcha nusxalar o'chiriladi (davom ettirilganda `play` qayta ochadi).
 */
import type { OfflinePlaybackWindow } from '@/lib/offline/playbackWindow';
import { offlinePlaceholder } from '@/lib/offline/playbackWindow';
import type { PlayerStore } from '@/player/store';

export interface AppStateLike {
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
}

export function bindOfflinePlayback(
  player: PlayerStore,
  win: OfflinePlaybackWindow,
  appState?: AppStateLike,
  tempTrackOf?: (uri: string) => string | null,
): () => void {
  let running: Promise<void> | null = null;
  let dirty = false;
  /** Fonda to'xtab turganda nusxalar o'chirilgan: ijro qayta boshlanmaguncha oyna ochilmaydi. */
  let suspended = false;

  const runSync = async () => {
    do {
      dirty = false;
      const { queue, index, repeat } = player.getState();
      if (index < 0) {
        win.releaseAll();
        continue;
      }
      const replacements = await win.sync(queue, index, repeat);
      for (const r of replacements) await player.getState().replaceUrl(r.index, r.url);
    } while (dirty);
  };
  const schedule = () => {
    if (suspended) return;
    if (running) {
      dirty = true;
      return;
    }
    running = runSync()
      .catch(() => undefined)
      .finally(() => {
        running = null;
      });
  };

  const unsub = player.subscribe((s, prev) => {
    if (suspended && (s.status === 'playing' || s.status === 'loading' || s.index < 0)) {
      suspended = false;
      schedule();
      return;
    }
    if (s.index !== prev.index || s.queue !== prev.queue || s.repeat !== prev.repeat) schedule();
  });

  /** Fonda va to'xtab turganda: hech qanday shifrsiz nusxa qolmaydi; navbat URL'lari belgiga qaytadi (dvigatelsiz). */
  const releaseIdle = () => {
    const { status, queue } = player.getState();
    if (status === 'playing' || status === 'loading') return;
    suspended = true;
    let changed = false;
    const next = queue.map((it) => {
      const id = tempTrackOf?.(it.url);
      if (!id) return it;
      changed = true;
      return { ...it, url: offlinePlaceholder(id) };
    });
    win.releaseAll();
    if (changed) player.setState({ queue: next });
  };
  const sub = appState?.addEventListener('change', (st) => {
    if (st === 'background' || st === 'inactive') releaseIdle();
  });

  return () => {
    unsub();
    sub?.remove();
  };
}
