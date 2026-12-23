import {
  classifyPlaySendStatus,
  clientQueuedPlaySchema,
  createPlayOutbox,
  createPlayTracker,
  type ClientPlayIngestResult,
  type ClientQueuedPlay,
  type PlayEndReason,
  type PlayOutbox,
} from '@zornavo/shared';
import type { PlayerState, TrackTransition } from '@/stores/player';
import { isApiError } from './api';

/**
 * Web pleyer → `POST /plays`. Har bir ijro seansi — bitta hodisa (haqiqiy eshitilgan vaqt, pauzalarsiz; `skipped`).
 * Hisoblash qoidasi (`min_play_seconds`, firibgarlik) serverda. Hodisalar `localStorage`da (foydalanuvchi bo'yicha)
 * navbatda turadi: tarmoq/5xx xatoda keyin qayta yuboriladi, `clientEventId` + `occurredAt` o'zgarmaydi (idempotent).
 * Sahifa yopilsa joriy seans saqlanadi va keyingi ochilishda yuboriladi.
 */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface WebPlayReporterDeps {
  storage: KeyValueStore;
  send(events: ClientQueuedPlay[]): Promise<ClientPlayIngestResult>;
  uuid(): string;
  now?: () => number;
  flushDelayMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
}

const queueKey = (uid: string) => `zn-plays-v1:${uid}`;
const currentKey = (uid: string) => `zn-plays-current-v1:${uid}`;

function parse(raw: string | null): ClientQueuedPlay[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    const arr = Array.isArray(v) ? v : [v];
    return arr.flatMap((x) => {
      const r = clientQueuedPlaySchema.safeParse(x);
      return r.success ? [r.data] : [];
    });
  } catch {
    return [];
  }
}

export const endReasonFor = (t: TrackTransition | null): PlayEndReason =>
  t === 'auto' ? 'completed' : t ? 'skipped' : 'stopped';

export interface WebPlayReporter {
  onPlayerState(s: PlayerState, prev: PlayerState | null): void;
  setUser(uid: string | null): Promise<void>;
  flush(): Promise<void>;
  /** Sahifa yashirildi/yopilmoqda — joriy seansni saqlash. */
  persistCurrent(): void;
  pending(): Promise<number>;
  dispose(): void;
}

export function createWebPlayReporter(deps: WebPlayReporterDeps): WebPlayReporter {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const outboxes = new Map<string, PlayOutbox>();
  let userId: string | null = null;
  let sessionUser: string | null = null;
  let timer: unknown = null;
  let lastPersist = 0;

  const outbox = (uid: string) => {
    let o = outboxes.get(uid);
    if (!o) {
      o = createPlayOutbox({
        storage: {
          load: async () => parse(deps.storage.getItem(queueKey(uid))),
          save: async (events) => {
            if (events.length) deps.storage.setItem(queueKey(uid), JSON.stringify(events));
            else deps.storage.removeItem(queueKey(uid));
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

  const schedule = () => {
    if (timer !== null) clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      void api.flush();
    }, deps.flushDelayMs ?? 3000);
  };

  const tracker = createPlayTracker({
    now,
    uuid: deps.uuid,
    platform: 'web',
    onEvent: (ev) => {
      const uid = sessionUser ?? userId;
      if (!uid) return;
      deps.storage.removeItem(currentKey(uid));
      void outbox(uid).enqueue(ev).then(schedule);
    },
  });

  const api: WebPlayReporter = {
    onPlayerState(s, prev) {
      const item = s.index >= 0 ? s.queue[s.index] : undefined;
      if (!item) {
        if (tracker.currentKey()) tracker.end('stopped');
      } else if (tracker.currentKey() !== item.key) {
        tracker.begin(
          {
            key: item.key,
            trackId: item.track.id,
            durationSec: s.duration || item.track.durationSec,
            source: s.source,
            ...(s.source === 'album' || s.source === 'playlist' || s.source === 'artist'
              ? { contextType: s.source, contextId: s.contextId }
              : {}),
          },
          endReasonFor(s.lastTransition),
        );
        sessionUser = userId;
      }
      tracker.setPlaying(s.isPlaying && !s.isBuffering);
      if (!prev || prev.position !== s.position) tracker.position(s.position);
      if (s.isPlaying && now() - lastPersist > 15_000) api.persistCurrent();
    },
    async setUser(uid) {
      userId = uid;
      if (!uid) return;
      if (!tracker.currentKey()) {
        const [ev] = parse(deps.storage.getItem(currentKey(uid)));
        deps.storage.removeItem(currentKey(uid));
        if (ev) await outbox(uid).enqueue(ev);
      }
      await api.flush();
    },
    async flush() {
      if (!userId) return;
      await outbox(userId)
        .flush()
        .catch(() => undefined);
    },
    persistCurrent() {
      lastPersist = now();
      const uid = sessionUser ?? userId;
      const snap = tracker.snapshot();
      if (uid && snap) deps.storage.setItem(currentKey(uid), JSON.stringify(snap.event));
    },
    pending: async () => (userId ? outbox(userId).size() : 0),
    dispose() {
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
  };
  return api;
}
