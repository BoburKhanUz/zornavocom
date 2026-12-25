/**
 * Navbatdagi CDN havolalarini o'z vaqtida tayyorlash (`lib/streamUrls.ts`):
 *  - trek almashganda / navbat o'zgarganda: joriy + keyingi `STREAM_LOOKAHEAD` trekdagi `zornavo-stream:` belgilari
 *    uchun havola olinadi (native dvigatel fonda keyingi trekka o'zi o'tadi — havola tayyor turishi shart);
 *  - joriy trek tugashiga `STREAM_REFRESH_LEAD_SEC` qolganda: keyingi trek havolasi u ijro etilib bo'linguncha yetmasa
 *    (imzo muddati qisqa) — yangilanadi.
 * Joriy trekning o'zi CDN 401/403 bersa — store `recover` (qayta imzolash + bir marta takrorlash).
 */
import { windowIndices } from '@/lib/offline/playbackWindow';
import {
  isPendingStreamUrl,
  needsStreamUrl,
  STREAM_LOOKAHEAD,
  STREAM_MIN_VALID_MS,
  STREAM_REFRESH_LEAD_SEC,
  type StreamResolver,
} from '@/lib/streamUrls';
import type { PlayerStore } from '@/player/store';

export interface StreamRefreshOptions {
  now?: () => number;
  lookahead?: number;
  leadSec?: number;
}

export function bindStreamRefresh(
  player: PlayerStore,
  resolver: StreamResolver,
  opts: StreamRefreshOptions = {},
): () => void {
  const now = opts.now ?? Date.now;
  const lookahead = opts.lookahead ?? STREAM_LOOKAHEAD;
  const leadSec = opts.leadSec ?? STREAM_REFRESH_LEAD_SEC;
  let running: Promise<void> | null = null;
  let dirty = false;
  let nearEndFor: string | null = null;
  let disposed = false;

  const apply = async (key: string, minValidMs: number, pendingOnly: boolean) => {
    const it = player.getState().queue.find((q) => q.key === key);
    if (!it) return;
    if (pendingOnly ? !isPendingStreamUrl(it.url) : !needsStreamUrl(it, now(), minValidMs)) return;
    try {
      const r = await resolver.resolve(it, { minValidMs });
      if (!r || disposed) return;
      // Kutish davomida element ko'chgan bo'lishi mumkin — kalit bo'yicha.
      const at = player.getState().queue.findIndex((q) => q.key === key);
      if (at >= 0)
        await player.getState().replaceUrl(at, r.url, { expiresAt: r.expiresAt, gainDb: r.gainDb });
    } catch {
      // Tarmoq xatosi: element belgi bo'lib qoladi — o'tishda `prepare` yoki xatoda `recover` qayta urinadi.
    }
  };

  const runOnce = async () => {
    const s = player.getState();
    if (s.index < 0) return;
    const win = windowIndices(s.queue.length, s.index, s.repeat, lookahead);
    const remainingSec = Math.max(
      0,
      (s.duration || s.queue[s.index]?.durationSec || 0) - s.position,
    );
    const nearEnd = remainingSec <= leadSec;
    for (const [n, i] of win.entries()) {
      const it = s.queue[i];
      if (!it) continue;
      if (n === 0) {
        // Joriy trek belgi bo'lib qolgan (native o'zi o'tgan): darhol havola.
        await apply(it.key, STREAM_MIN_VALID_MS, true);
      } else if (n === 1 && nearEnd) {
        // Keyingi trek: joriy tugaguncha + zaxira muddat amal qilmasa — yangilash.
        await apply(it.key, remainingSec * 1000 + STREAM_MIN_VALID_MS, false);
      } else {
        await apply(it.key, STREAM_MIN_VALID_MS, true);
      }
    }
  };

  const schedule = () => {
    if (disposed) return;
    if (running) {
      dirty = true;
      return;
    }
    running = (async () => {
      do {
        dirty = false;
        await runOnce();
      } while (dirty && !disposed);
    })()
      .catch(() => undefined)
      .finally(() => {
        running = null;
      });
  };

  const unsub = player.subscribe((s, prev) => {
    if (s.index !== prev.index || s.queue !== prev.queue || s.repeat !== prev.repeat) {
      schedule();
      return;
    }
    if (s.position !== prev.position && s.index >= 0) {
      const cur = s.queue[s.index];
      const remaining = (s.duration || cur?.durationSec || 0) - s.position;
      if (cur && remaining <= leadSec && nearEndFor !== cur.key) {
        nearEndFor = cur.key;
        schedule();
      }
    }
  });
  schedule();

  return () => {
    disposed = true;
    unsub();
  };
}
