import type { ServedAd, TrackSummary } from '@zornavo/shared';

export type RepeatMode = 'off' | 'all' | 'one';
export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error';

/** Navbatdagi element: katalog treki + ijro havolasi. */
export interface QueueItem extends TrackSummary {
  url: string;
  /** Loudness normallashtirish tavsiyasi (dB, API'dan); offline nusxada yo'q. */
  gainDb?: number | null;
  /** Navbatdagi noyob kalit (bir trek navbatda ikki marta bo'lishi mumkin). */
  key: string;
  /** Imzolangan CDN havolasi muddati (epoch ms); null/yo'q — muddatsiz yoki hali olinmagan (`zornavo-stream:` belgisi). */
  urlExpiresAt?: number | null;
  /** Treklar orasiga qo'yilgan audio reklama (tarixga/ijro statistikasiga yozilmaydi). */
  ad?: ServedAd;
}

export interface EngineTrack {
  id: string;
  url: string;
  title: string;
  artist: string;
  artwork?: string;
  duration: number;
  gainDb?: number | null;
}

export type RemoteAction = 'play' | 'pause' | 'next' | 'previous' | 'stop' | 'seek';

/** Lock screen / bildirishnoma / Media Session'da ko'rsatiladigan amallar (reklama vaqtida cheklanadi). */
export interface RemoteControls {
  next: boolean;
  previous: boolean;
  seek: boolean;
}

export type EngineEvent =
  | { type: 'state'; state: PlaybackStatus }
  | { type: 'progress'; position: number; duration: number; buffered: number }
  | { type: 'trackChanged'; index: number }
  | { type: 'queueEnded' }
  | { type: 'error'; message: string }
  | { type: 'remote'; action: RemoteAction; position?: number };

/**
 * Audio dvigatel interfeysi. Native'da react-native-track-player, web'da HTMLAudioElement.
 * Store navbatning yagona manbai; dvigatel navbatni aks ettiradi (lock screen va fonda
 * keyingi trekka o'tish native tarafda uzilishsiz ishlashi uchun).
 */
export interface PlayerEngine {
  setup(): Promise<void>;
  setQueue(tracks: EngineTrack[], startIndex: number, autoplay: boolean): Promise<void>;
  /** Joriy trekni to'xtatmasdan qolgan navbatni qayta quradi (shuffle uchun). */
  rebuildAround(before: EngineTrack[], after: EngineTrack[]): Promise<void>;
  add(tracks: EngineTrack[], insertBeforeIndex?: number): Promise<void>;
  remove(index: number): Promise<void>;
  /** Navbatdagi element manbasini almashtirish (offline nusxa ochilganda/yopilganda). Joriy trek bo'lsa — qayta yuklanadi. */
  replace(index: number, track: EngineTrack): Promise<void>;
  move(from: number, to: number): Promise<void>;
  skipTo(index: number): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seekTo(seconds: number): Promise<void>;
  setRepeat(mode: RepeatMode): Promise<void>;
  /** Ovoz balandligini tenglashtirish yoqilgan/o'chirilgan (joriy trekka darhol qo'llanadi). */
  setNormalize?(enabled: boolean): Promise<void>;
  /** Crossfade davomiyligi (s, 0 — o'chiq). Faqat native dvigatel (bitta pleyer: fade-out/fade-in). */
  setCrossfade?(sec: number): Promise<void>;
  /** Tashqi boshqaruv tugmalarini cheklash (reklama vaqtida "keyingi"/surish yashiriladi). */
  setRemoteControls?(controls: RemoteControls): Promise<void>;
  reset(): Promise<void>;
  subscribe(listener: (e: EngineEvent) => void): () => void;
}
