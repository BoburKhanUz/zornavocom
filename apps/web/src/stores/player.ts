import {
  collectionPlayIntent,
  nextRepeatMode,
  shuffleContextOf,
  withHandover,
  type PlaySource,
  type QueueHandover,
  type TrackSummary,
} from '@zornavo/shared';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { StreamInfo } from '@/lib/api/schemas';
import type { AudioEngineLike, AudioPrefs } from '@/lib/audio/engine';
import { PRELOAD_LEAD_SEC } from '@/lib/audio/dsp';

export type RepeatMode = 'off' | 'all' | 'one';

export interface QueueItem {
  /** navbatdagi noyob kalit (bir trek ikki marta qo'shilishi mumkin) */
  key: string;
  track: TrackSummary;
}

/** Oxirgi trek almashuvi (tinglash hodisasi `skipped` belgisi uchun). */
export type TrackTransition = 'skip' | 'auto' | 'previous' | 'jump';

export interface PlayerState {
  queue: QueueItem[];
  /** shuffle o'chirilganda tiklash uchun asl tartib */
  originalQueue: QueueItem[] | null;
  index: number;
  source: PlaySource;
  /** ijro qayerdan boshlangan (albom/pleylist/artist id) — kartadagi tugma holati uchun */
  contextId: string | null;
  /** Navbat oxiriga qo'shilgan to'lqin: birinchi treki boshlanganda kontekst almashadi. */
  handover: QueueHandover<PlayContext> | null;
  isPlaying: boolean;
  isBuffering: boolean;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  error: string | null;
  /** Uyqu taymeri: shu vaqtda (ms, epoch) ijro to'xtaydi. */
  sleepEndsAt: number | null;
  /** Uyqu taymeri: joriy trek tugaganda to'xtash. */
  sleepAtTrackEnd: boolean;
  lastTransition: TrackTransition | null;
}

/** Ijro konteksti: statistika manbasi va manba id'si. */
export type PlayContext = Pick<PlayerState, 'source' | 'contextId'>;

/** Uyqu taymeri: daqiqalar, `'track'` — trek oxirida, `null` — bekor qilish. */
export type SleepTimerValue = number | 'track' | null;

export interface PlayerActions {
  playQueue(
    tracks: TrackSummary[],
    startIndex?: number,
    source?: PlaySource,
    contextId?: string | null,
  ): Promise<void>;
  playTrack(track: TrackSummary, source?: PlaySource): Promise<void>;
  togglePlay(): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  next(auto?: boolean): Promise<void>;
  prev(): Promise<void>;
  seek(sec: number): void;
  seekBy(delta: number): void;
  setVolume(v: number): void;
  toggleMute(): void;
  toggleShuffle(): void;
  cycleRepeat(): void;
  addToQueue(track: TrackSummary): void;
  playNext(track: TrackSummary): void;
  removeAt(index: number): void;
  /** Oxiriga qo'shilgan elementlar (`keys`) boshlanganda kontekst almashadi (`null` — bekor). */
  setHandover(h: QueueHandover<PlayContext> | null): void;
  move(from: number, to: number): void;
  jumpTo(index: number): Promise<void>;
  clearUpcoming(): void;
  setSleepTimer(v: SleepTimerValue): void;
}

export type PlayerStore = PlayerState & PlayerActions;

export interface PlayerDeps {
  engine: AudioEngineLike;
  /** `skip: true` — foydalanuvchi oldingi trekni o'tkazib yubordi (server bepul tarif limitini hisoblaydi). */
  resolveStream(track: TrackSummary, opts?: { skip?: boolean }): Promise<StreamInfo>;
  /** Server skip limitini rad etdi (`429 SKIP_LIMIT_REACHED`) — oldingi trek davom etadi. */
  onSkipLimit?(details: unknown): void;
  /**
   * Bepul tarifning soatlik skip limiti (entitlements `skipLimitPerHour`, `free_skip_limit_per_hour` sozlamasidan);
   * null/0 — cheksiz. Faqat navbat oxiridagi "Keyingi" uchun mahalliy hisobda ishlatiladi (u yerda server so'rovi yo'q).
   */
  skipLimitPerHour?(): number | null;
  /** Ijro uchun ruxsat: false bo'lsa kirish oynasi ochiladi va ijro boshlanmaydi. */
  canPlay(): boolean;
  onAuthRequired(): void;
  /** 18+ yashirilganmi */
  hideExplicit?(): boolean;
  onError?(message: string): void;
  random?(): number;
  /** Crossfade/gapless sozlamalari (berilmasa — o'chiq). */
  audioPrefs?(): Pick<AudioPrefs, 'crossfadeSec' | 'gapless'>;
  /** Uyqu taymeri ijroni to'xtatganda (UI xabari uchun). */
  onSleep?(): void;
  /**
   * Reklama: server stream javobida `adDue` bersa (chastota `ad_frequency_tracks` sozlamasidan, serverda),
   * trek yuklanishidan oldin audio reklama qo'yiladi. Promise reklama tugagach/o'tkazilgach hal bo'ladi.
   */
  playAd?(): Promise<void>;
  /** Boshqa trek tanlanganda davom etayotgan reklamani to'xtatish. */
  cancelAd?(): void;
  now?(): number;
  /**
   * Bepul tarif (`free_shuffle_only`, entitlement `shuffleOnly`): albom/pleylist/"Yoqqanlar" faqat aralash ijro etiladi,
   * "bittasini takrorlash" yo'q. Berilmasa — cheklov yo'q.
   */
  shuffleOnly?(): boolean;
  /** Bepul tarif cheklovi ishga tushdi — upsell oynasi (sabab: aralashni o'chirish yoki bittasini takrorlash). */
  onPremiumRequired?(reason: 'shuffle' | 'repeat'): void;
}

/**
 * Imzolangan CDN havolasi (`expiresAt`, API `MEDIA_URL_TTL_SEC`, standart 300 s) shundan kam qolganda eskirgan
 * hisoblanadi: pauzadan keyin davom ettirishda havola yangilanib, joriy pozitsiyadan qayta yuklanadi.
 */
export const STREAM_EXPIRY_MARGIN_MS = 10_000;
/** CDN 401/403 dan keyin qayta imzolash: bir trekda bir marta (shuncha soniya eshitilgandan keyin yana mumkin). */
export const STREAM_RECOVER_AGAIN_AFTER_SEC = 30;

/** `429 SKIP_LIMIT_REACHED` (ApiError shakli: `{ code }`). */
export const isSkipLimitError = (e: unknown) =>
  typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'SKIP_LIMIT_REACHED';

let keySeq = 0;
const toItem = (track: TrackSummary): QueueItem => ({ key: `q${++keySeq}`, track });

export function shuffleKeepingFirst<T>(items: T[], first: number, random = Math.random): T[] {
  const head = items[first];
  const rest = items.filter((_, i) => i !== first);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j]!, rest[i]!];
  }
  return head === undefined ? rest : [head, ...rest];
}

export const initialPlayerState: PlayerState = {
  queue: [],
  originalQueue: null,
  index: -1,
  source: 'other',
  contextId: null,
  handover: null,
  isPlaying: false,
  isBuffering: false,
  position: 0,
  duration: 0,
  volume: 0.8,
  muted: false,
  shuffle: false,
  repeat: 'off',
  error: null,
  sleepEndsAt: null,
  sleepAtTrackEnd: false,
  lastTransition: null,
};

export function createPlayerStore(
  deps: PlayerDeps,
  initial: Partial<PlayerState> = {},
): StoreApi<PlayerStore> {
  const random = deps.random ?? Math.random;

  return createStore<PlayerStore>()((rawSet, get) => {
    // Navbat/indeks o'zgarganda kutilayotgan kontekst almashuvi (avtomatik davom ettirish) shu yerda qo'llanadi.
    const set = (p: Partial<PlayerState> | ((s: PlayerState) => Partial<PlayerState>)): void =>
      rawSet((s) => withHandover<PlayContext, PlayerState>(s, typeof p === 'function' ? p(s) : p));
    const current = () => get().queue[get().index]?.track;
    const prefs = () => deps.audioPrefs?.() ?? { crossfadeSec: 0, gapless: false };

    /** Oldindan olingan oqim (gapless/crossfade): navbat elementi kaliti bo'yicha. */
    let prefetched: { key: string; stream: Promise<StreamInfo> } | null = null;
    /** Joriy trek uchun oldindan yuklash / erta o'tish bir marta bajariladi. */
    let preloadedFor: string | null = null;
    let advancedFor: string | null = null;
    let sleepTimer: ReturnType<typeof setTimeout> | null = null;
    const now = () => deps.now?.() ?? Date.now();
    /** Mahalliy skip jurnali (oxirgi soat): server hisoblagan skiplar ham shu yerga yoziladi — navbat oxiri uchun. */
    let skipLog: number[] = [];
    const HOUR_MS = 3_600_000;
    const recentSkips = () => (skipLog = skipLog.filter((x) => now() - x < HOUR_MS));
    const recordSkip = () => {
      recentSkips();
      skipLog.push(now());
    };
    /**
     * Navbat oxirida qo'lda "Keyingi" (takrorlash o'chiq) — mobil bilan bir xil (docs/DECISIONS.md "Navbat oxirida
     * Keyingi"): ijro muloyim to'xtaydi (pauza + trek boshiga), navbat va joriy trek o'zgarmaydi. Bosish skip
     * hisoblanadi: bepul tarifda soatlik limit tekshiriladi va sarflanadi (keyingi trek yo'q — faqat mahalliy hisob).
     */
    function stopAtQueueEnd() {
      const limit = deps.skipLimitPerHour?.() ?? null;
      if (limit !== null && limit > 0) {
        const recent = recentSkips();
        if (recent.length >= limit) {
          const oldest = recent[0]!;
          deps.onSkipLimit?.({
            retryAfterSec: Math.max(0, Math.ceil((oldest + HOUR_MS - now()) / 1000)),
            limit,
          });
          return;
        }
        recordSkip();
      }
      deps.engine.pause();
      deps.engine.seek(0);
      set({ isPlaying: false, position: 0, lastTransition: 'skip' });
    }
    /** Joriy yuklangan oqim havolasining muddati (navbat elementi kaliti bo'yicha). */
    let active: { key: string; expiresAt: number | null } | null = null;
    let lastRecovery: { key: string; position: number } | null = null;
    const expiryOf = (s: StreamInfo) => {
      const t = s.expiresAt ? Date.parse(s.expiresAt) : NaN;
      return Number.isFinite(t) ? t : null;
    };
    const activeExpired = (key: string | undefined) =>
      !!active &&
      active.key === key &&
      active.expiresAt !== null &&
      active.expiresAt - now() < STREAM_EXPIRY_MARGIN_MS;

    /**
     * Joriy trek havolasini qayta olib, `position` dan davom etish (muddati o'tgan imzo). `recovery` — xatodan keyin
     * (bir marta qoidasi). Qaytaradi: qayta yuklandimi.
     */
    async function reloadCurrent(recovery: boolean, autoplay = true): Promise<boolean> {
      const { index, queue, position } = get();
      const item = queue[index];
      if (!item) return false;
      if (recovery) {
        if (
          lastRecovery?.key === item.key &&
          position - lastRecovery.position < STREAM_RECOVER_AGAIN_AFTER_SEC
        )
          return false;
        lastRecovery = { key: item.key, position };
      }
      set({ isBuffering: true, error: null });
      try {
        const stream = await deps.resolveStream(item.track);
        if (get().queue[get().index]?.key !== item.key) return true;
        active = { key: item.key, expiresAt: expiryOf(stream) };
        // Trek o'rtasida reklama qo'yilmaydi (adDue keyingi trekda yana keladi).
        await deps.engine.load(stream, { autoplay, startAt: position > 0 ? position : undefined });
        return true;
      } catch (e) {
        const message = e instanceof Error ? e.message : 'stream error';
        set({ error: message, isBuffering: false, isPlaying: false });
        deps.onError?.(message);
        return true;
      }
    }

    const failCurrent = (message: string) => {
      set({ error: message, isPlaying: false, isBuffering: false });
      deps.onError?.(message);
    };
    /** Navbatda keyingi o'rin (repeat/oxirini hisobga olib); yo'q bo'lsa -1. */
    function upcomingIndex(): number {
      const { index, queue, repeat } = get();
      if (repeat === 'one') return -1;
      if (index + 1 < queue.length) return index + 1;
      return repeat === 'all' && queue.length > 1 ? 0 : -1;
    }

    function streamFor(item: QueueItem, opts?: { skip?: boolean }): Promise<StreamInfo> {
      // Skip (`?skip=1`) oldindan olingan oqimni ishlatmaydi — server limitni hisoblashi kerak.
      if (prefetched?.key === item.key && !opts?.skip) {
        const s = prefetched.stream;
        prefetched = null;
        return s;
      }
      if (prefetched?.key === item.key) prefetched = null;
      return deps.resolveStream(item.track, opts);
    }

    /** Trek oxiriga yaqinlashganda: keyingisini oldindan yuklash va (crossfade yoqilgan bo'lsa) erta o'tish. */
    function nearEnd(position: number) {
      const { duration, queue, index, isPlaying, sleepAtTrackEnd } = get();
      const item = queue[index];
      if (!item || !isPlaying || duration <= 0) return;
      const { crossfadeSec, gapless } = prefs();
      if (!crossfadeSec && !gapless) return;
      const remaining = duration - position;
      const ni = upcomingIndex();
      const nextItem = ni >= 0 ? queue[ni] : undefined;
      if (!nextItem || sleepAtTrackEnd) return;
      if (remaining <= crossfadeSec + PRELOAD_LEAD_SEC && preloadedFor !== item.key) {
        preloadedFor = item.key;
        const stream = deps.resolveStream(nextItem.track);
        prefetched = { key: nextItem.key, stream };
        void stream
          .then((s) => deps.engine.preload?.(s))
          .catch(() => {
            if (prefetched?.key === nextItem.key) prefetched = null;
          });
      }
      if (crossfadeSec > 0 && remaining <= crossfadeSec && advancedFor !== item.key) {
        advancedFor = item.key;
        void loadIndex(ni, true, 'auto', Math.min(crossfadeSec, Math.max(1, remaining)));
      }
    }

    async function loadIndex(
      index: number,
      autoplay = true,
      transition: TrackTransition = 'jump',
      crossfadeSec = 0,
    ) {
      const item = get().queue[index];
      if (!item) return;
      deps.cancelAd?.();
      const { position, duration, source, contextId, handover } = get();
      const before = { index: get().index, position, duration, source, contextId, handover };
      set({
        index,
        position: 0,
        duration: item.track.durationSec,
        error: null,
        isBuffering: true,
        lastTransition: transition,
      });
      try {
        const stream = await streamFor(item, transition === 'skip' ? { skip: true } : undefined);
        // Boshqa trek tanlangan bo'lsa, eskisini yuklamaymiz
        if (get().queue[get().index]?.key !== item.key) return;
        active = { key: item.key, expiresAt: expiryOf(stream) };
        // Ijrosiz yuklashda (navbat oxiri) reklama qo'yilmaydi — keyingi ijroda server yana `adDue` beradi.
        if (stream.adDue && autoplay && deps.playAd) {
          deps.engine.pause();
          await deps.playAd().catch(() => undefined);
          if (get().queue[get().index]?.key !== item.key) return;
        }
        await deps.engine.load(stream, { autoplay, crossfadeSec });
        if (transition === 'skip') recordSkip();
      } catch (e) {
        if (transition === 'skip' && isSkipLimitError(e)) {
          // Limit tugadi: joriy trek uzilmaydi, navbat holati qaytariladi.
          if (get().queue[get().index]?.key === item.key)
            set({ ...before, isBuffering: false, lastTransition: null });
          deps.onSkipLimit?.((e as { details?: unknown }).details);
          return;
        }
        const message = e instanceof Error ? e.message : 'stream error';
        set({ error: message, isBuffering: false, isPlaying: false });
        deps.onError?.(message);
      }
    }

    deps.engine.setListeners({
      onTime: (position) => {
        set({ position });
        nearEnd(position);
      },
      onDuration: (duration) => set({ duration }),
      onPlaying: (isPlaying) => set({ isPlaying }),
      onBuffering: (isBuffering) => set({ isBuffering }),
      onEnded: () => void get().next(true),
      onError: (message) => {
        // Havola muddati o'tgan bo'lsa (Safari native HLS / progressive — HTTP kodi ko'rinmaydi) — qayta imzolab takrorlash.
        const key = get().queue[get().index]?.key;
        if (activeExpired(key)) {
          void reloadCurrent(true).then((ok) => ok || failCurrent(message));
          return;
        }
        failCurrent(message);
      },
      onStreamExpired: () => {
        void reloadCurrent(true).then((ok) => ok || failCurrent('HTTP 403'));
      },
    });

    const gate = () => {
      if (deps.canPlay()) return true;
      deps.onAuthRequired();
      return false;
    };

    return {
      ...initialPlayerState,
      ...initial,

      async playQueue(tracks, startIndex = 0, source = 'other', contextId = null) {
        if (!gate()) return;
        const start = tracks[startIndex];
        const list = deps.hideExplicit?.() ? tracks.filter((t) => !t.explicit) : tracks;
        if (list.length === 0) return;
        let idx = start ? Math.max(0, list.indexOf(start)) : 0;
        // Bepul tarif: to'plamda trek tanlanmaydi — aralash rejim, tasodifiy trekdan.
        const intent = collectionPlayIntent(
          {
            shuffleOnly: deps.shuffleOnly?.() ?? false,
            context: shuffleContextOf(source, contextId),
            index: idx,
            total: list.length,
          },
          random,
        );
        if (intent.restricted) {
          idx = intent.startIndex;
          set({ shuffle: true, repeat: get().repeat === 'one' ? 'off' : get().repeat });
        }
        let items = list.map(toItem);
        let originalQueue: QueueItem[] | null = null;
        if (get().shuffle) {
          originalQueue = items;
          items = shuffleKeepingFirst(items, idx, random);
          idx = 0;
        }
        set({ queue: items, originalQueue, source, contextId });
        await loadIndex(idx);
      },

      playTrack(track, source = 'other') {
        return get().playQueue([track], 0, source);
      },

      async togglePlay() {
        if (get().isPlaying) get().pause();
        else await get().play();
      },

      async play() {
        if (!gate()) return;
        if (get().index < 0) return;
        if (get().error) {
          await loadIndex(get().index);
          return;
        }
        // Uzoq pauzadan keyin imzo eskirgan: yangi havola bilan joriy pozitsiyadan (aks holda CDN 403).
        if (activeExpired(get().queue[get().index]?.key)) {
          set({ isPlaying: true });
          await reloadCurrent(false);
          return;
        }
        set({ isPlaying: true });
        await deps.engine.play();
      },

      pause() {
        deps.engine.pause();
        set({ isPlaying: false });
      },

      async next(auto = false) {
        const { index, queue, repeat } = get();
        if (queue.length === 0) return;
        if (auto && get().sleepAtTrackEnd) {
          // Uyqu taymeri: trek tugadi — to'xtaymiz
          deps.engine.pause();
          set({ isPlaying: false, sleepAtTrackEnd: false });
          deps.onSleep?.();
          return;
        }
        if (auto && repeat === 'one') {
          deps.engine.seek(0);
          await deps.engine.play();
          return;
        }
        const transition: TrackTransition = auto ? 'auto' : 'skip';
        if (index + 1 < queue.length) return loadIndex(index + 1, true, transition);
        if (repeat === 'all' || (!auto && repeat !== 'off')) return loadIndex(0, true, transition);
        if (auto) {
          deps.engine.pause();
          deps.engine.seek(0);
          set({ isPlaying: false, position: 0 });
          return;
        }
        // qo'lda "keyingi" oxirida (takrorlash o'chiq): pauza + joriy trek boshiga
        stopAtQueueEnd();
      },

      async prev() {
        const { index, position, repeat, queue } = get();
        if (position > 3 || index <= 0) {
          if (index <= 0 && repeat === 'all' && position <= 3 && queue.length > 1)
            return loadIndex(queue.length - 1, true, 'previous');
          deps.engine.seek(0);
          set({ position: 0 });
          return;
        }
        await loadIndex(index - 1, true, 'previous');
      },

      seek(sec) {
        const duration = get().duration || current()?.durationSec || 0;
        const clamped = Math.max(0, Math.min(sec, duration));
        deps.engine.seek(clamped);
        set({ position: clamped });
      },

      seekBy(delta) {
        get().seek(get().position + delta);
      },

      setVolume(v) {
        const volume = Math.min(1, Math.max(0, v));
        const muted = volume === 0 ? true : false;
        deps.engine.setVolume(volume, muted);
        set({ volume, muted });
      },

      toggleMute() {
        const muted = !get().muted;
        const volume = !muted && get().volume === 0 ? 0.5 : get().volume;
        deps.engine.setVolume(volume, muted);
        set({ muted, volume });
      },

      toggleShuffle() {
        const { shuffle, queue, index, originalQueue } = get();
        if (shuffle && deps.shuffleOnly?.() && shuffleContextOf(get().source, get().contextId)) {
          deps.onPremiumRequired?.('shuffle');
          return;
        }
        if (!shuffle) {
          set({
            shuffle: true,
            originalQueue: queue,
            queue: shuffleKeepingFirst(queue, index, random),
            index: queue.length ? 0 : -1,
          });
        } else {
          const cur = queue[index];
          const restored = originalQueue ?? queue;
          // asl tartibda bo'lmagan (keyin qo'shilgan) elementlar oxirida qoladi
          const extra = queue.filter((q) => !restored.some((r) => r.key === q.key));
          const merged = [...restored.filter((r) => queue.some((q) => q.key === r.key)), ...extra];
          set({
            shuffle: false,
            originalQueue: null,
            queue: merged,
            index: cur ? merged.findIndex((q) => q.key === cur.key) : -1,
          });
        }
      },

      cycleRepeat() {
        const shuffleOnly = deps.shuffleOnly?.() ?? false;
        const cur = get().repeat;
        const next: RepeatMode = nextRepeatMode(cur, shuffleOnly);
        // Bepul tarifda "bittasini takrorlash" o'tkazib yuboriladi va upsell ko'rsatiladi.
        if (shuffleOnly && cur === 'all') deps.onPremiumRequired?.('repeat');
        set({ repeat: next });
      },

      addToQueue(track) {
        const item = toItem(track);
        set((s) => ({
          queue: [...s.queue, item],
          originalQueue: s.originalQueue ? [...s.originalQueue, item] : null,
        }));
        if (get().index < 0) set({ index: 0 });
      },

      playNext(track) {
        const item = toItem(track);
        set((s) => {
          const q = [...s.queue];
          q.splice(s.index + 1, 0, item);
          return {
            queue: q,
            originalQueue: s.originalQueue ? [...s.originalQueue, item] : null,
            index: s.index < 0 ? 0 : s.index,
          };
        });
      },

      setHandover(handover) {
        set({ handover });
      },

      removeAt(i) {
        const { queue, index } = get();
        if (i < 0 || i >= queue.length || i === index) return;
        const removed = queue[i]!;
        set((s) => ({
          queue: s.queue.filter((_, j) => j !== i),
          originalQueue: s.originalQueue?.filter((q) => q.key !== removed.key) ?? null,
          index: i < index ? index - 1 : index,
        }));
      },

      move(from, to) {
        const { queue, index } = get();
        if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return;
        const q = [...queue];
        const [item] = q.splice(from, 1);
        q.splice(to, 0, item!);
        const curKey = queue[index]?.key;
        set({ queue: q, index: curKey ? q.findIndex((x) => x.key === curKey) : index });
      },

      async jumpTo(i) {
        if (!gate()) return;
        if (i >= 0 && i < get().queue.length) await loadIndex(i);
      },

      clearUpcoming() {
        set((s) => ({ queue: s.queue.slice(0, s.index + 1), originalQueue: null }));
      },

      setSleepTimer(v) {
        if (sleepTimer) clearTimeout(sleepTimer);
        sleepTimer = null;
        if (v === null) return set({ sleepEndsAt: null, sleepAtTrackEnd: false });
        if (v === 'track') return set({ sleepEndsAt: null, sleepAtTrackEnd: true });
        const ms = Math.max(1, v) * 60_000;
        set({ sleepEndsAt: Date.now() + ms, sleepAtTrackEnd: false });
        sleepTimer = setTimeout(() => {
          sleepTimer = null;
          set({ sleepEndsAt: null });
          if (get().isPlaying) {
            get().pause();
            deps.onSleep?.();
          }
        }, ms);
      },
    };
  });
}
