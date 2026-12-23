import type { PlaySource, TrackSummary } from '@zornavo/shared';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { joinArtists } from '@/lib/format';
import type { EngineEvent, EngineTrack, PlaybackStatus, PlayerEngine, QueueItem, RemoteAction, RemoteControls, RepeatMode } from './types';

export interface PlayerState {
  queue: QueueItem[];
  index: number;
  /** Shuffle yoqilganda asl tartib (qayta tiklash uchun). */
  originalOrder: string[] | null;
  status: PlaybackStatus;
  position: number;
  duration: number;
  buffered: number;
  shuffle: boolean;
  repeat: RepeatMode;
  sleepTimerEndsAt: number | null;
  sleepAtTrackEnd: boolean;
  /** Bepul tarifda soatiga skip limiti (admin sozlamasi). null — cheksiz. */
  skipLimit: number | null;
  skipLog: number[];
  error: string | null;
  source: string | null;
  /** Statistika manbasi (`POST /plays` `source`) va kontekst (albom/pleylist/artist id). */
  playSource: PlaySource | null;
  contextId: string | null;
  /** Oxirgi trek almashuvi qanday bo'lgan (tinglash hodisasi `skipped` belgisi uchun). */
  lastTransition: TrackTransition | null;
  /** Oxirgi rad etilgan skip (limit tugagan): UI xabar ko'rsatadi. */
  skipDenied: { at: number; retryAfterSec: number | null } | null;
}

export interface PlayQueueOptions {
  shuffle?: boolean;
  /** Ko'rsatiladigan kontekst nomi (albom/pleylist sarlavhasi). */
  source?: string;
  playSource?: PlaySource;
  contextId?: string;
}

export type TrackTransition = 'skip' | 'auto' | 'previous' | 'jump';

/**
 * Lock screen / quloqchin / Bluetooth buyrug'ini ushlash (masalan reklama boshqaruvchisi). `true` — buyruq
 * qayta ishlandi (yoki rad etildi), store o'zi bajarmaydi.
 */
export type RemoteInterceptor = (action: RemoteAction, position?: number) => boolean;

/** Reklama o'tkazilishi mumkinmi: kreativ `skippableAfterMs` (server) dan keyin; null — o'tkazib bo'lmaydi. */
export function adSkippableAt(item: QueueItem | undefined, positionSec: number): boolean {
  const ad = item?.ad;
  if (!ad) return true;
  return ad.skippableAfterMs !== null && positionSec * 1000 >= ad.skippableAfterMs;
}

/**
 * Tashqi boshqaruv tugmalari (lock screen, bildirishnoma, Media Session) qaysi amallarga ruxsat beradi.
 * Reklama vaqtida: oldinga/orqaga surish va "oldingi" yo'q; "keyingi" — faqat reklama o'tkazilishi mumkin bo'lganda.
 */
export function remoteControlsFor(s: Pick<PlayerState, 'queue' | 'index' | 'position'>): RemoteControls {
  const item = s.index >= 0 ? s.queue[s.index] : undefined;
  if (!item?.ad) return { next: true, previous: true, seek: true };
  return { next: adSkippableAt(item, s.position), previous: false, seek: false };
}

/** Server skip ruxsati: `GET /tracks/:id/stream?skip=1` (429 `SKIP_LIMIT_REACHED` — rad). */
export type SkipDecision = { ok: true } | { ok: false; retryAfterSec?: number | null; limit?: number | null };

export interface PlayerActions {
  playQueue(tracks: (TrackSummary & { url: string })[], startIndex?: number, opts?: PlayQueueOptions): Promise<void>;
  togglePlay(): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  /** @returns false — skip limiti tugagan. */
  next(opts?: { userInitiated?: boolean }): Promise<boolean>;
  previous(): Promise<void>;
  seek(seconds: number): Promise<void>;
  skipTo(index: number): Promise<boolean>;
  toggleShuffle(): Promise<void>;
  cycleRepeat(): Promise<void>;
  addToQueue(track: TrackSummary & { url: string }): Promise<void>;
  playNext(track: TrackSummary & { url: string }): Promise<void>;
  removeFromQueue(index: number): Promise<void>;
  moveInQueue(from: number, to: number): Promise<void>;
  setSleepTimer(minutes: number | 'end' | null): void;
  setSkipLimit(limit: number | null): void;
  canSkip(): boolean;
  /** Navbat elementi URL'ini almashtirish (offline ijro oynasi). */
  replaceUrl(index: number, url: string): Promise<void>;
  /** Remote buyruqlarni ushlovchi (reklama boshqaruvchisi). null — olib tashlash. */
  setRemoteInterceptor(fn: RemoteInterceptor | null): void;
  reset(): Promise<void>;
  handleEngineEvent(e: EngineEvent): void;
}

export type PlayerStore = StoreApi<PlayerState & PlayerActions>;

export interface PlayerStoreDeps {
  engine: PlayerEngine;
  random?: () => number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /**
   * Trekka o'tishdan oldin ijro URL'ini tayyorlash (offline: shifrsiz nusxani ochish). null — URL o'zgarmaydi.
   * Xato bo'lsa o'tish baribir bajariladi (dvigatel xato holatini ko'rsatadi).
   */
  prepare?: (item: QueueItem) => Promise<string | null>;
  /** Foydalanuvchi "keyingi"ni bosganda server limitini tekshirish (tarmoq xatosida ruxsat beriladi). */
  authorizeSkip?: (target: QueueItem) => Promise<SkipDecision>;
}

export const initialPlayerState: PlayerState = {
  queue: [],
  index: -1,
  originalOrder: null,
  status: 'idle',
  position: 0,
  duration: 0,
  buffered: 0,
  shuffle: false,
  repeat: 'off',
  sleepTimerEndsAt: null,
  sleepAtTrackEnd: false,
  skipLimit: null,
  skipLog: [],
  error: null,
  source: null,
  playSource: null,
  contextId: null,
  lastTransition: null,
  skipDenied: null,
};

const HOUR = 3600_000;
/** Shundan ko'p eshitilgan bo'lsa "oldingi" tugmasi trek boshiga qaytaradi. */
export const PREVIOUS_RESTART_THRESHOLD_SEC = 3;

let keySeq = 0;
const toItem = (t: TrackSummary & { url: string; gainDb?: number | null }): QueueItem => ({ ...t, key: `${t.id}:${++keySeq}` });

export const toEngineTrack = (t: QueueItem): EngineTrack => ({
  id: t.key,
  url: t.url,
  title: t.title,
  artist: joinArtists(t.artists),
  artwork: t.coverUrl && !t.coverUrl.startsWith('data:') ? t.coverUrl : undefined,
  duration: t.durationSec,
  gainDb: t.gainDb ?? null,
});

/** Fisher–Yates. */
export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export function createPlayerStore(deps: PlayerStoreDeps): PlayerStore {
  const { engine } = deps;
  const random = deps.random ?? Math.random;
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let sleepHandle: unknown = null;
  let remoteInterceptor: RemoteInterceptor | null = null;

  return createStore<PlayerState & PlayerActions>()((set, get) => {
    const recordSkip = () => {
      const t = now();
      set({ skipLog: [...get().skipLog.filter((x) => t - x < HOUR), t] });
    };

    /** `index` dagi element ijroga tayyormi — kerak bo'lsa `deps.prepare` bilan URL almashtiriladi. */
    const ensurePlayable = async (i: number) => {
      const item = get().queue[i];
      if (!deps.prepare || !item) return false;
      let url: string | null = null;
      try {
        url = await deps.prepare(item);
      } catch {
        return false;
      }
      if (!url || url === item.url) return false;
      await get().replaceUrl(i, url);
      return true;
    };

    const clearSleep = () => {
      if (sleepHandle !== null) clearTimer(sleepHandle);
      sleepHandle = null;
      set({ sleepTimerEndsAt: null, sleepAtTrackEnd: false });
    };

    return {
      ...initialPlayerState,

      async playQueue(tracks, startIndex = 0, opts = {}) {
        if (tracks.length === 0) return;
        let items = tracks.map(toItem);
        let start = Math.min(Math.max(0, startIndex), items.length - 1);
        let originalOrder: string[] | null = null;
        const shuffle = opts.shuffle ?? get().shuffle;
        if (shuffle) {
          originalOrder = items.map((i) => i.key);
          const first = items[start]!;
          const rest = items.filter((_, i) => i !== start);
          items = [first, ...shuffled(rest, random)];
          start = 0;
        }
        if (deps.prepare) {
          const url = await deps.prepare(items[start]!).catch(() => null);
          if (url) items = items.map((it, i) => (i === start ? { ...it, url } : it));
        }
        set({ queue: items, index: start, originalOrder, shuffle, status: 'loading', position: 0, duration: items[start]!.durationSec, error: null, source: opts.source ?? null, playSource: opts.playSource ?? null, contextId: opts.contextId ?? null, lastTransition: 'jump' });
        await engine.setQueue(items.map(toEngineTrack), start, true);
      },

      async togglePlay() {
        if (get().status === 'playing') await get().pause();
        else await get().play();
      },

      async play() {
        const { index, status } = get();
        if (index < 0) return;
        // Offline nusxa (fonda) o'chirilgan bo'lsa — qayta ochiladi va pozitsiya tiklanadi.
        const pos = get().position;
        if (await ensurePlayable(index)) {
          if (status !== 'ended' && pos > 0) await engine.seekTo(pos);
        } else if (status === 'ended') await engine.seekTo(0);
        await engine.play();
      },

      async pause() {
        await engine.pause();
      },

      canSkip() {
        const { skipLimit, skipLog } = get();
        if (skipLimit === null) return true;
        const t = now();
        return skipLog.filter((x) => t - x < HOUR).length < skipLimit;
      },

      async next(opts = {}) {
        const { queue, index, repeat } = get();
        if (index < 0) return false;
        let target = index + 1;
        if (target >= queue.length) {
          if (repeat === 'all') target = 0;
          else return false;
        }
        if (opts.userInitiated) {
          if (!get().canSkip()) {
            const oldest = get().skipLog.filter((x) => now() - x < HOUR)[0];
            set({ skipDenied: { at: now(), retryAfterSec: oldest !== undefined ? Math.ceil((oldest + HOUR - now()) / 1000) : null } });
            return false;
          }
          const decision = deps.authorizeSkip ? await deps.authorizeSkip(queue[target]!) : ({ ok: true } as const);
          if (!decision.ok) {
            set({ skipDenied: { at: now(), retryAfterSec: decision.retryAfterSec ?? null }, ...(decision.limit ? { skipLimit: decision.limit } : {}) });
            return false;
          }
          // Kutish davomida navbat o'zgargan bo'lsa (boshqa trek tanlandi) — eskisiga o'tmaymiz.
          if (get().queue[target]?.key !== queue[target]!.key || get().index !== index) return false;
          recordSkip();
        }
        await ensurePlayable(target);
        set({ index: target, position: 0, duration: queue[target]!.durationSec, lastTransition: opts.userInitiated ? 'skip' : 'auto' });
        await engine.skipTo(target);
        await engine.play();
        return true;
      },

      async previous() {
        const { index, position, queue, repeat } = get();
        if (index < 0) return;
        if (position > PREVIOUS_RESTART_THRESHOLD_SEC || (index === 0 && repeat !== 'all')) {
          set({ position: 0 });
          await engine.seekTo(0);
          return;
        }
        const target = index === 0 ? queue.length - 1 : index - 1;
        await ensurePlayable(target);
        set({ index: target, position: 0, duration: queue[target]!.durationSec, lastTransition: 'previous' });
        await engine.skipTo(target);
        await engine.play();
      },

      async seek(seconds) {
        const s = Math.max(0, Math.min(seconds, get().duration || seconds));
        set({ position: s });
        await engine.seekTo(s);
      },

      async skipTo(i) {
        const { queue, index } = get();
        if (i < 0 || i >= queue.length || i === index) return false;
        await ensurePlayable(i);
        set({ index: i, position: 0, duration: queue[i]!.durationSec, lastTransition: 'jump' });
        await engine.skipTo(i);
        await engine.play();
        return true;
      },

      async toggleShuffle() {
        const { queue, index, shuffle, originalOrder } = get();
        if (index < 0) {
          set({ shuffle: !shuffle });
          return;
        }
        const current = queue[index]!;
        let next: QueueItem[];
        let nextIndex: number;
        if (!shuffle) {
          const rest = queue.filter((_, i) => i !== index);
          next = [current, ...shuffled(rest, random)];
          nextIndex = 0;
          set({ originalOrder: queue.map((q) => q.key) });
        } else {
          const byKey = new Map(queue.map((q) => [q.key, q]));
          const restored = (originalOrder ?? []).map((k) => byKey.get(k)).filter((q): q is QueueItem => Boolean(q));
          // Shuffle paytida qo'shilgan treklar oxiriga qo'shiladi.
          const extra = queue.filter((q) => !originalOrder?.includes(q.key));
          next = [...restored, ...extra];
          nextIndex = next.findIndex((q) => q.key === current.key);
          set({ originalOrder: null });
        }
        set({ queue: next, index: nextIndex, shuffle: !shuffle });
        await engine.rebuildAround(next.slice(0, nextIndex).map(toEngineTrack), next.slice(nextIndex + 1).map(toEngineTrack));
      },

      async cycleRepeat() {
        const order: RepeatMode[] = ['off', 'all', 'one'];
        const repeat = order[(order.indexOf(get().repeat) + 1) % order.length]!;
        set({ repeat });
        await engine.setRepeat(repeat);
      },

      async addToQueue(track) {
        if (get().index < 0) return get().playQueue([track]);
        const item = toItem(track);
        set({ queue: [...get().queue, item], originalOrder: get().originalOrder ? [...get().originalOrder!, item.key] : null });
        await engine.add([toEngineTrack(item)]);
      },

      async playNext(track) {
        const { index, queue } = get();
        if (index < 0) return get().playQueue([track]);
        const item = toItem(track);
        const q = [...queue];
        q.splice(index + 1, 0, item);
        set({ queue: q });
        await engine.add([toEngineTrack(item)], index + 1 < queue.length ? index + 1 : undefined);
      },

      async removeFromQueue(i) {
        const { queue, index } = get();
        if (i < 0 || i >= queue.length || i === index) return;
        const removed = queue[i]!;
        set({
          queue: queue.filter((_, k) => k !== i),
          index: i < index ? index - 1 : index,
          originalOrder: get().originalOrder?.filter((k) => k !== removed.key) ?? null,
        });
        await engine.remove(i);
      },

      async moveInQueue(from, to) {
        const { queue, index } = get();
        if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return;
        const q = [...queue];
        const [item] = q.splice(from, 1);
        q.splice(to, 0, item!);
        const currentKey = queue[index]?.key;
        set({ queue: q, index: q.findIndex((x) => x.key === currentKey) });
        await engine.move(from, to);
      },

      setSleepTimer(minutes) {
        clearSleep();
        if (minutes === null) return;
        if (minutes === 'end') {
          set({ sleepAtTrackEnd: true });
          return;
        }
        const ms = minutes * 60_000;
        set({ sleepTimerEndsAt: now() + ms });
        sleepHandle = setTimer(() => {
          sleepHandle = null;
          set({ sleepTimerEndsAt: null });
          void get().pause();
        }, ms);
      },

      async replaceUrl(i, url) {
        const q = get().queue;
        const item = q[i];
        if (!item || item.url === url) return;
        const next = { ...item, url };
        set({ queue: q.map((it, k) => (k === i ? next : it)) });
        await engine.replace(i, toEngineTrack(next));
      },

      setRemoteInterceptor(fn) {
        remoteInterceptor = fn;
      },

      setSkipLimit(limit) {
        set({ skipLimit: limit });
      },

      async reset() {
        clearSleep();
        set({ ...initialPlayerState, repeat: get().repeat, skipLimit: get().skipLimit });
        await engine.reset();
      },

      handleEngineEvent(e) {
        switch (e.type) {
          case 'state':
            set({ status: e.state, ...(e.state === 'error' ? {} : { error: null }) });
            return;
          case 'progress':
            set({ position: e.position, duration: e.duration || get().duration, buffered: e.buffered });
            return;
          case 'trackChanged': {
            const prev = get().index;
            if (e.index === prev || e.index < 0 || e.index >= get().queue.length) return;
            set({ index: e.index, position: 0, duration: get().queue[e.index]!.durationSec, lastTransition: 'auto' });
            // "Trek oxirida to'xtatish" uyqu taymeri.
            if (get().sleepAtTrackEnd && prev >= 0) {
              set({ sleepAtTrackEnd: false });
              void get().pause();
            }
            return;
          }
          case 'queueEnded':
            set({ status: 'ended', position: get().duration });
            if (get().sleepAtTrackEnd) set({ sleepAtTrackEnd: false });
            return;
          case 'error':
            set({ status: 'error', error: e.message });
            return;
          case 'remote': {
            if (remoteInterceptor?.(e.action, e.position)) return;
            // Himoya (ushlovchi ulanmagan bo'lsa ham): reklama vaqtida lock screen/quloqchin "keyingi", "oldingi"
            // va surish reklamani erta tugatmaydi. O'tkazish — faqat reklama boshqaruvchisi orqali (skippableAfterMs).
            const cur = get().index >= 0 ? get().queue[get().index] : undefined;
            if (cur?.ad && (e.action === 'next' || e.action === 'previous' || e.action === 'seek')) return;
            switch (e.action) {
              case 'play':
                void get().play();
                return;
              case 'pause':
              case 'stop':
                void get().pause();
                return;
              case 'next':
                void get().next({ userInitiated: true });
                return;
              case 'previous':
                void get().previous();
                return;
              case 'seek':
                if (typeof e.position === 'number') void get().seek(e.position);
                return;
            }
            return;
          }
        }
      },
    };
  });
}
