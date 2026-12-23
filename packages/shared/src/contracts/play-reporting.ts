/**
 * Tinglash hodisalarini yig'ish va yuborish — platformaga bog'liq bo'lmagan mantiq (web va mobil bir xil ishlatadi).
 *
 * Model: har bir ijro seansi (navbatdagi element boshlanishidan tugashigacha) — bitta `POST /plays` hodisasi.
 * Klient haqiqatan eshitilgan vaqtni (pauzalar hisobga olinmaydi) yuboradi, hisoblash qoidalari (`min_play_seconds`,
 * firibgarlik signallari) serverda. Seans tugashi: trek almashdi (skip yoki avtomatik), navbat tugadi, ilova yopildi.
 *
 * Navbat (outbox): hodisalar saqlanadi va paket bilan (≤ 200) yuboriladi; tarmoq yo'q yoki 5xx/401/429 — qoladi,
 * server rad etganlari (eskirgan, trek yo'q) va 4xx validatsiya — tashlanadi. `clientEventId` + `occurredAt`
 * o'zgarmaydi, shuning uchun qayta yuborish idempotent.
 */
import type { PlaySource } from '../enums';
import type { ClientPlayIngestResult, ClientQueuedPlay } from './listener-parity';

/** Server qabul oynasi: 14 kundan eski hodisa rad etiladi — navbatda saqlab o'tirmaymiz. */
export const PLAY_QUEUE_MAX_AGE_MS = 14 * 24 * 3600_000 - 3600_000;
/** Bitta so'rovdagi hodisalar (API: ≤ 200). */
export const PLAY_BATCH_SIZE = 200;
/** Navbat chegarasi (eng eskilari tashlanadi). */
export const PLAY_QUEUE_MAX = 2000;
/** Shundan qisqa seanslar yuborilmaydi (bir zumda o'tkazib yuborish shovqini). */
export const PLAY_MIN_REPORT_MS = 1000;
/** "Skip" deb hisoblanmaydi: trek oxiriga shuncha yaqin bo'lsa — tugagan. */
export const PLAY_COMPLETE_SLACK_MS = 5000;

export type PlayEndReason = 'completed' | 'skipped' | 'stopped';

export interface PlaySessionStart {
  /** Navbat elementining noyob kaliti (bir trek ketma-ket ikki marta bo'lishi mumkin). */
  key: string;
  trackId: string;
  durationSec: number;
  source?: PlaySource | string | null;
  contextType?: ClientQueuedPlay['contextType'];
  contextId?: string | null;
  isOffline?: boolean;
  quality?: ClientQueuedPlay['quality'];
}

export interface PlayTrackerOptions {
  now?: () => number;
  uuid: () => string;
  platform?: ClientQueuedPlay['platform'];
  appVersion?: string;
  onEvent: (event: ClientQueuedPlay) => void;
}

interface ActiveSession {
  start: PlaySessionStart;
  clientEventId: string;
  startedAt: number;
  accumulatedMs: number;
  playingSince: number | null;
  lastPositionSec: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCES = new Set<string>(['search', 'recommendation', 'playlist', 'album', 'artist', 'radio', 'chart', 'library', 'share', 'other']);

export function normalizePlaySource(s: string | null | undefined): PlaySource {
  return s && SOURCES.has(s) ? (s as PlaySource) : 'other';
}

/** Saqlangan seans (ilova o'ldirilsa keyingi ishga tushishda hodisa sifatida yuboriladi). */
export interface PlaySessionSnapshot {
  event: ClientQueuedPlay;
  key: string;
}

export interface PlayTracker {
  /** Yangi seans (oldingisi bo'lsa `reason` bilan yakunlanadi). */
  begin(start: PlaySessionStart, previousReason?: PlayEndReason): void;
  setPlaying(playing: boolean): void;
  /** Pozitsiya: "bitta trekni takrorlash" aylanishini aniqlash uchun (oxiridan boshiga sakrash = yangi seans). */
  position(sec: number): void;
  /** Joriy seansni yakunlaydi. `skipped` uchun trek oxiriga yaqin bo'lsa `completed` deb olinadi. */
  end(reason: PlayEndReason): void;
  /** Joriy seans kaliti (yo'q bo'lsa null). */
  currentKey(): string | null;
  listenedMs(): number;
  /** Tugallanmagan seans — saqlash uchun (`stopped` deb). */
  snapshot(): PlaySessionSnapshot | null;
}

export function createPlayTracker(opts: PlayTrackerOptions): PlayTracker {
  const now = opts.now ?? Date.now;
  let s: ActiveSession | null = null;

  const listened = () => (s ? s.accumulatedMs + (s.playingSince !== null ? Math.max(0, now() - s.playingSince) : 0) : 0);

  function toEvent(session: ActiveSession, reason: PlayEndReason, ms: number): ClientQueuedPlay | null {
    const st = session.start;
    if (!UUID.test(st.trackId)) return null;
    const durMs = Math.max(0, Math.round(st.durationSec * 1000));
    // Eshitilgan vaqt trek uzunligidan oshmaydi (orqaga o'tkazishlar; server 1.5× dan ortig'ini firibgarlik deb belgilaydi).
    const capped = durMs > 0 ? Math.min(ms, durMs) : ms;
    const skipped = reason === 'skipped' && !(durMs > 0 && capped >= durMs - PLAY_COMPLETE_SLACK_MS);
    return {
      clientEventId: session.clientEventId,
      trackId: st.trackId,
      occurredAt: new Date(session.startedAt).toISOString(),
      durationListenedMs: Math.min(Math.round(capped), 24 * 3600_000),
      source: normalizePlaySource(st.source ?? null),
      ...(st.contextType ? { contextType: st.contextType } : {}),
      ...(st.contextId && UUID.test(st.contextId) ? { contextId: st.contextId } : {}),
      skipped,
      ...(st.quality ? { quality: st.quality } : {}),
      isOffline: Boolean(st.isOffline),
      ...(opts.platform ? { platform: opts.platform } : {}),
      ...(opts.appVersion ? { appVersion: opts.appVersion.slice(0, 40) } : {}),
    };
  }

  function finish(reason: PlayEndReason) {
    if (!s) return;
    const ms = listened();
    const session = s;
    s = null;
    if (ms < PLAY_MIN_REPORT_MS) return;
    const ev = toEvent(session, reason, ms);
    if (ev) opts.onEvent(ev);
  }

  function open(start: PlaySessionStart, playing: boolean) {
    s = { start, clientEventId: opts.uuid(), startedAt: now(), accumulatedMs: 0, playingSince: playing ? now() : null, lastPositionSec: 0 };
  }

  return {
    begin(start, previousReason = 'stopped') {
      const wasPlaying = s?.playingSince != null;
      finish(previousReason);
      open(start, wasPlaying);
    },
    setPlaying(playing) {
      if (!s) return;
      if (playing && s.playingSince === null) {
        s.playingSince = now();
        // Seans pauzada ochilgan bo'lsa — boshlanish vaqti haqiqiy ijro boshlangan payt.
        if (s.accumulatedMs === 0) s.startedAt = s.playingSince;
      }
      else if (!playing && s.playingSince !== null) {
        s.accumulatedMs += Math.max(0, now() - s.playingSince);
        s.playingSince = null;
      }
    },
    position(sec) {
      if (!s || !Number.isFinite(sec)) return;
      const dur = s.start.durationSec;
      // Takrorlash: oxirgi 10% dan boshiga qaytdi va kamida yarmi eshitilgan — oldingi aylanish tugadi.
      if (dur > 0 && s.lastPositionSec >= dur * 0.9 && sec < 3 && listened() >= dur * 500) {
        const start = s.start;
        const playing = s.playingSince !== null;
        finish('completed');
        open(start, playing);
      }
      if (s) s.lastPositionSec = sec;
    },
    end(reason) {
      finish(reason);
    },
    currentKey: () => s?.start.key ?? null,
    listenedMs: listened,
    snapshot() {
      if (!s) return null;
      const ms = listened();
      if (ms < PLAY_MIN_REPORT_MS) return null;
      const ev = toEvent(s, 'stopped', ms);
      return ev ? { event: ev, key: s.start.key } : null;
    },
  };
}

// =====================================================================
// Navbat (outbox)
// =====================================================================

export interface PlayOutboxStorage {
  load(): Promise<ClientQueuedPlay[]>;
  save(events: ClientQueuedPlay[]): Promise<void>;
}

/** Xato turi: `retry` — keyin yana urinib ko'riladi; `drop` — paket tashlanadi. */
export type PlaySendFailure = 'retry' | 'drop';

export interface PlayOutboxOptions {
  storage: PlayOutboxStorage;
  send: (events: ClientQueuedPlay[]) => Promise<ClientPlayIngestResult>;
  classifyError: (err: unknown) => PlaySendFailure;
  now?: () => number;
}

export interface PlayFlushResult {
  sent: number;
  dropped: number;
  remaining: number;
  failed: boolean;
}

export interface PlayOutbox {
  enqueue(event: ClientQueuedPlay): Promise<void>;
  /** Navbatni yuboradi (bir vaqtda bitta). */
  flush(): Promise<PlayFlushResult>;
  size(): Promise<number>;
}

/** HTTP holati bo'yicha standart tasnif: tarmoq/5xx/401/408/429 — qayta; boshqa 4xx — tashlash. */
export function classifyPlaySendStatus(status: number | null | undefined): PlaySendFailure {
  if (!status) return 'retry';
  if (status >= 500 || status === 401 || status === 408 || status === 429) return 'retry';
  return status >= 400 ? 'drop' : 'retry';
}

export function createPlayOutbox(opts: PlayOutboxOptions): PlayOutbox {
  const now = opts.now ?? Date.now;
  let chain: Promise<unknown> = Promise.resolve();
  let flushing: Promise<PlayFlushResult> | null = null;

  /** Saqlash amallari ketma-ket (enqueue va flush bir-birini yozib yubormasin). */
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const p = chain.then(fn, fn);
    chain = p.catch(() => undefined);
    return p;
  }

  const fresh = (events: ClientQueuedPlay[]) => {
    const floor = now() - PLAY_QUEUE_MAX_AGE_MS;
    return events.filter((e) => Date.parse(e.occurredAt) >= floor);
  };

  async function load(): Promise<ClientQueuedPlay[]> {
    try {
      const list = await opts.storage.load();
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  return {
    enqueue(event) {
      return serial(async () => {
        const list = fresh(await load()).filter((e) => e.clientEventId !== event.clientEventId);
        list.push(event);
        await opts.storage.save(list.slice(-PLAY_QUEUE_MAX));
      });
    },
    size: () => serial(async () => fresh(await load()).length),
    flush() {
      if (flushing) return flushing;
      flushing = (async () => {
        let sent = 0;
        let dropped = 0;
        let failed = false;
        /** Saqlash ishlamasa ham (masalan xotira to'la) bir hodisa ikki marta yuborilmasin va sikl tugasin. */
        const processed = new Set<string>();
        for (;;) {
          const batch = await serial(async () => {
            const all = await load();
            const ok = fresh(all);
            dropped += all.length - ok.length;
            if (ok.length !== all.length) await opts.storage.save(ok);
            return ok.filter((e) => !processed.has(e.clientEventId)).slice(0, PLAY_BATCH_SIZE);
          });
          if (batch.length === 0) break;
          batch.forEach((e) => processed.add(e.clientEventId));
          let removeIds: Set<string>;
          try {
            const res = await opts.send(batch);
            // Rad etilganlar (TRACK_NOT_FOUND, PLAY_TIMESTAMP_OUT_OF_RANGE) qayta yuborilmaydi.
            dropped += res.rejected.length;
            sent += batch.length - res.rejected.length;
            removeIds = new Set(batch.map((e) => e.clientEventId));
          } catch (err) {
            if (opts.classifyError(err) === 'retry') {
              batch.forEach((e) => processed.delete(e.clientEventId));
              failed = true;
              break;
            }
            dropped += batch.length;
            removeIds = new Set(batch.map((e) => e.clientEventId));
          }
          await serial(async () => {
            const rest = (await load()).filter((e) => !removeIds.has(e.clientEventId));
            await opts.storage.save(rest);
          });
        }
        const remaining = await serial(async () => (await load()).length);
        return { sent, dropped, remaining, failed };
      })().finally(() => {
        flushing = null;
      });
      return flushing;
    },
  };
}
