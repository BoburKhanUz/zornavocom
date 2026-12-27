import {
  classifyPlaySendStatus,
  clientQueuedPlaySchema,
  createPlayOutbox,
  createPlayTracker,
  type ClientPlayIngestResult,
  type ClientQueuedPlay,
  type PlayEndReason,
  type PlayOutbox,
  type PlaySessionStart,
  type PlayTracker,
} from '@zornavo/shared';
import type { StateStorage } from 'zustand/middleware';
import { isApiError } from '@/api/errors';
import type { PlayerState, TrackTransition } from '@/player/store';
import type { QueueItem } from '@/player/types';

/**
 * Mobil pleyer → `POST /plays`. Har bir ijro seansi bitta hodisa (haqiqiy eshitilgan vaqt, `skipped`), offline
 * bo'lsa qurilmada navbatda turadi (foydalanuvchi bo'yicha alohida) va internet qaytganda paket bilan yuboriladi.
 * Ilova o'ldirilsa — joriy seans har 15 s saqlanadi va keyingi ishga tushishda yuboriladi.
 */
export interface PlayReporterDeps {
  storage: StateStorage;
  send: (events: ClientQueuedPlay[]) => Promise<ClientPlayIngestResult>;
  uuid: () => string;
  platform?: ClientQueuedPlay['platform'];
  appVersion?: string;
  now?: () => number;
  /** Hodisa navbatga tushgandan keyin yuborishgacha kutish (bir nechta skip — bitta so'rov). */
  flushDelayMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
}

const queueKey = (userId: string) => `zornavo.plays.v1.${userId}`;
const currentKey = (userId: string) => `zornavo.plays.current.v1.${userId}`;

function parseList(raw: string | null): ClientQueuedPlay[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return [];
    return arr.flatMap((x) => {
      const r = clientQueuedPlaySchema.safeParse(x);
      return r.success ? [r.data] : [];
    });
  } catch {
    return [];
  }
}

export function reasonFor(t: TrackTransition | null): PlayEndReason {
  return t === 'auto' ? 'completed' : t ? 'skipped' : 'stopped';
}

const isLocalUrl = (url: string) => !/^https?:\/\//i.test(url);

export function sessionStartFor(item: QueueItem, source: string | null): PlaySessionStart {
  return {
    key: item.key,
    trackId: item.id,
    durationSec: item.durationSec,
    source,
    isOffline: isLocalUrl(item.url),
  };
}

export interface PlayReporter {
  /** Pleyer holati o'zgardi (store obunasi). */
  onPlayerState(s: PlayerState, prev: PlayerState | null): void;
  /** Kirgan foydalanuvchi (navbat shu foydalanuvchiga yoziladi); null — chiqdi. */
  setUser(userId: string | null): Promise<void>;
  /** Navbatni yuborish (internet qaytdi, ilova faollashdi ...). */
  flush(): Promise<void>;
  /** Joriy seansni saqlash (ilova fonga o'tdi). */
  persistCurrent(): Promise<void>;
  /** Testlar uchun. */
  pending(): Promise<number>;
  dispose(): void;
}

export function createPlayReporter(deps: PlayReporterDeps): PlayReporter {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const flushDelay = deps.flushDelayMs ?? 3000;
  const outboxes = new Map<string, PlayOutbox>();
  let userId: string | null = null;
  /** Joriy seans qaysi foydalanuvchiniki (chiqishda ham to'g'ri navbatga yozilsin). */
  let sessionUser: string | null = null;
  let timer: unknown = null;
  let lastPersist = 0;

  const outboxFor = (uid: string) => {
    let o = outboxes.get(uid);
    if (!o) {
      o = createPlayOutbox({
        storage: {
          load: async () => parseList(await deps.storage.getItem(queueKey(uid))),
          save: async (events) => {
            await deps.storage.setItem(queueKey(uid), JSON.stringify(events));
          },
        },
        send: deps.send,
        classifyError: (e) => (isApiError(e) ? classifyPlaySendStatus(e.statusCode) : 'retry'),
        now,
      });
      outboxes.set(uid, o);
    }
    return o;
  };

  const tracker: PlayTracker = createPlayTracker({
    now,
    uuid: deps.uuid,
    platform: deps.platform,
    appVersion: deps.appVersion,
    onEvent: (ev) => {
      const uid = sessionUser ?? userId;
      if (!uid) return;
      void outboxFor(uid)
        .enqueue(ev)
        .then(() => deps.storage.removeItem(currentKey(uid)))
        .then(() => schedule());
    },
  });

  function schedule() {
    if (timer !== null) clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      void api.flush();
    }, flushDelay);
  }

  async function restoreKilledSession(uid: string) {
    if (tracker.currentKey()) return;
    const raw = await deps.storage.getItem(currentKey(uid));
    if (!raw) return;
    const [ev] = parseList(`[${raw}]`);
    await deps.storage.removeItem(currentKey(uid));
    if (ev) await outboxFor(uid).enqueue(ev);
  }

  const api: PlayReporter = {
    onPlayerState(s, prev) {
      const item = s.index >= 0 ? s.queue[s.index] : undefined;
      if (s.status === 'ended' && prev?.status !== 'ended') tracker.end('completed');
      if (!item) {
        if (tracker.currentKey()) tracker.end('stopped');
      } else if (
        tracker.currentKey() !== item.key &&
        (s.status !== 'ended' || prev?.status === 'ended')
      ) {
        // "Trek tugadi" holatida yangi seans faqat foydalanuvchi qayta tinglaganda ochiladi.
        tracker.begin(sessionStartFor(item, s.source), reasonFor(s.lastTransition));
        sessionUser = userId;
      }
      tracker.setPlaying(s.status === 'playing');
      if (!prev || s.position !== prev.position) tracker.position(s.position);
      if (s.status === 'playing' && now() - lastPersist > 15_000) void api.persistCurrent();
    },
    async setUser(uid) {
      userId = uid;
      if (!uid) return;
      await restoreKilledSession(uid).catch(() => undefined);
      await api.flush();
    },
    async flush() {
      const uid = userId;
      if (!uid) return;
      await outboxFor(uid)
        .flush()
        .catch(() => undefined);
    },
    async persistCurrent() {
      lastPersist = now();
      const uid = sessionUser ?? userId;
      const snap = tracker.snapshot();
      if (!uid || !snap) return;
      await deps.storage.setItem(currentKey(uid), JSON.stringify(snap.event));
    },
    pending: async () => (userId ? outboxFor(userId).size() : 0),
    dispose() {
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
  };
  return api;
}
