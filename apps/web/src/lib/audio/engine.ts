import type Hls from 'hls.js';
import type { StreamInfo } from '../api/schemas';
import { hlsXhrSetup } from './hls-xhr';
import {
  EQ_BANDS,
  EQ_PRESETS,
  crossfadeGains,
  elementVolume,
  normalizationGain,
  type EqPreset,
} from './dsp';

export interface EngineEvents {
  onTime(position: number): void;
  onDuration(duration: number): void;
  onPlaying(playing: boolean): void;
  onBuffering(buffering: boolean): void;
  onEnded(): void;
  onError(message: string): void;
  /**
   * CDN imzolangan havola rad etildi (HTTP 401/403 — muddati o'tgan): store yangi havola olib, joriy pozitsiyadan
   * qayta yuklaydi. Berilmasa — `onError`.
   */
  onStreamExpired?(): void;
}

/** Foydalanuvchi audio sozlamalari (Sozlamalar → Audio). */
export interface AudioPrefs {
  /** 0 — o'chiq; aks holda treklar orasidagi o'tish davomiyligi (s). */
  crossfadeSec: number;
  /** Keyingi trekni oldindan yuklab, pauzasiz o'tish. */
  gapless: boolean;
  /** Ovoz balandligini normallashtirish (API `gainDb`). */
  normalize: boolean;
  eq: EqPreset;
}

export const DEFAULT_AUDIO_PREFS: AudioPrefs = {
  crossfadeSec: 0,
  gapless: true,
  normalize: true,
  eq: 'flat',
};

export interface LoadOptions {
  autoplay: boolean;
  startAt?: number;
  /** >0 — joriy trek ijro etilayotgan bo'lsa shuncha soniyada silliq o'tish (crossfade). */
  crossfadeSec?: number;
}

/**
 * hls.js fatal xatosiga javob: CDN 401/403 — imzolangan havola muddati o'tgan (`expired`, qayta urinish foydasiz:
 * store yangi havola oladi); boshqa tarmoq xatosi — qayta yuklash; media xatosi — tiklash; qolgani — xato.
 */
export function hlsFatalAction(
  data: { type: string; response?: { code?: number } | null },
  types: { NETWORK_ERROR: string; MEDIA_ERROR: string },
): 'expired' | 'retry' | 'recoverMedia' | 'error' {
  if (data.type === types.NETWORK_ERROR) {
    const code = data.response?.code;
    return code === 401 || code === 403 ? 'expired' : 'retry';
  }
  if (data.type === types.MEDIA_ERROR) return 'recoverMedia';
  return 'error';
}

/** Pleyer store ishlatadigan minimal audio interfeysi (testlarda soxta engine bilan almashtiriladi). */
export interface AudioEngineLike {
  load(stream: StreamInfo, opts: LoadOptions): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  seek(sec: number): void;
  setVolume(volume: number, muted: boolean): void;
  stop(): void;
  setListeners(events: EngineEvents): void;
  /** Keyingi trekni zaxira "deck"ka oldindan yuklash (gapless/crossfade uchun). */
  preload?(stream: StreamInfo): Promise<void>;
  configure?(prefs: AudioPrefs): void;
}

/** Bitta ijro "deck"i: audio element + (kerak bo'lsa) hls.js va WebAudio gain tuguni. */
interface Deck {
  audio: HTMLAudioElement;
  hls: Hls | null;
  url: string | null;
  gainDb: number | null;
  /** Erta tinglash kalit tokeni (stream grant'dan; faqat API kalit so'roviga qo'shiladi). */
  keyToken: string | null;
  /** 0..1 — crossfade jarayonidagi ulush. */
  fade: number;
  node: GainNode | null;
}

type AudioCtxCtor = typeof AudioContext;
const audioContextCtor = (): AudioCtxCtor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioCtxCtor; webkitAudioContext?: AudioCtxCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
};

/**
 * Ikki "deck"li audio engine: HTMLAudioElement + hls.js (Safari'da native HLS), progressive fayllar to'g'ridan-to'g'ri.
 *
 * - Gapless: keyingi trek zaxira deckka oldindan yuklanadi (`preload`), tugaganda darhol almashtiriladi.
 * - Crossfade: `load(..., { crossfadeSec })` — yangi trek zaxira deckda boshlanadi, teng quvvatli egri bilan o'tiladi.
 * - Normallashtirish va ekvalayzer: WebAudio (MediaElementSource → GainNode → 5 polosali biquad → chiqish).
 *   hls.js MSE (blob URL) orqali ishlaydi va segmentlarni CORS bilan oladi, shuning uchun WebAudio grafigi
 *   "jim" bo'lib qolmaydi. Grafik faqat foydalanuvchi ijro boshlaganda (gesture) yaratiladi. WebAudio bo'lmasa
 *   normallashtirish faqat pasaytirish (element.volume) bilan ishlaydi, ekvalayzer o'chiq.
 */
export class HtmlAudioEngine implements AudioEngineLike {
  private readonly decks: [Deck, Deck];
  private active = 0;
  private events: EngineEvents | null = null;
  private loadToken = 0;
  private volume = 1;
  private muted = false;
  private prefs: AudioPrefs = { ...DEFAULT_AUDIO_PREFS };
  private ctx: AudioContext | null = null;
  private filters: BiquadFilterNode[] = [];
  private analyserNode: AnalyserNode | null = null;
  /** Vizualizator (oqim osmoni) spektrni so'radi — grafik normallashtirish/EQ o'chiq bo'lsa ham yaratiladi. */
  private wantViz = false;
  private fadeTimer: ReturnType<typeof setInterval> | null = null;
  private fadeOut: Deck | null = null;

  constructor() {
    this.decks = [this.createDeck(), this.createDeck()];
  }

  /** Faol (eshitilayotgan) audio element. */
  get audio(): HTMLAudioElement {
    return this.decks[this.active]!.audio;
  }

  private get cur(): Deck {
    return this.decks[this.active]!;
  }

  private get standby(): Deck {
    return this.decks[1 - this.active]!;
  }

  private createDeck(): Deck {
    const a = new Audio();
    a.preload = 'auto';
    a.crossOrigin = 'anonymous';
    a.setAttribute('data-zornavo-player', '');
    const deck: Deck = {
      audio: a,
      hls: null,
      url: null,
      gainDb: null,
      keyToken: null,
      fade: 1,
      node: null,
    };
    const live = () => this.cur === deck;
    a.addEventListener('timeupdate', () => live() && this.events?.onTime(a.currentTime));
    a.addEventListener(
      'durationchange',
      () => live() && Number.isFinite(a.duration) && this.events?.onDuration(a.duration),
    );
    a.addEventListener('playing', () => {
      if (this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => {});
      if (!live()) return;
      this.events?.onBuffering(false);
      this.events?.onPlaying(true);
    });
    a.addEventListener('pause', () => live() && this.events?.onPlaying(false));
    a.addEventListener('waiting', () => live() && this.events?.onBuffering(true));
    a.addEventListener('canplay', () => live() && this.events?.onBuffering(false));
    a.addEventListener('ended', () => live() && this.events?.onEnded());
    a.addEventListener('error', () => {
      if (live() && a.error && a.error.code !== MediaError.MEDIA_ERR_ABORTED)
        this.events?.onError(a.error.message || 'media error');
    });
    // Playwright/devtools uchun: DOMga qo'shamiz (ko'rinmaydi)
    a.hidden = true;
    document.body.appendChild(a);
    return deck;
  }

  setListeners(events: EngineEvents) {
    this.events = events;
  }

  configure(prefs: AudioPrefs) {
    this.prefs = { ...prefs };
    // Sozlama o'zgarishi foydalanuvchi bosgan paytda keladi — grafikni hozir yaratish xavfsiz (ijro ketayotgan bo'lsa).
    if (!this.cur.audio.paused) this.ensureGraph();
    this.applyEq();
    this.applyAll();
  }

  // ---------- WebAudio ----------

  private wantsGraph() {
    return this.prefs.normalize || this.prefs.eq !== 'flat' || this.wantViz;
  }

  /**
   * Chiqish spektri uchun AnalyserNode (faqat o'qish uchun "tap": EQ'dan keyin parallel ulanadi, ovoz yo'liga,
   * crossfade va normallashtirishga ta'sir qilmaydi). Grafik hali yo'q bo'lsa, keyingi ijroda (gesture) yaratiladi —
   * shu sababli `null` qaytishi mumkin; chaqiruvchi har kadrda qayta so'raydi.
   */
  requestAnalyser(): AnalyserNode | null {
    if (!this.wantViz) {
      this.wantViz = true;
      if (!this.cur.audio.paused) this.ensureGraph();
    }
    return this.analyserNode;
  }

  private ensureGraph() {
    if (this.ctx || !this.wantsGraph()) {
      if (this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => {});
      return;
    }
    const Ctor = audioContextCtor();
    if (!Ctor) return;
    try {
      const ctx = new Ctor();
      const filters = EQ_BANDS.map((freq, i) => {
        const f = ctx.createBiquadFilter();
        f.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = 1;
        return f;
      });
      for (let i = 0; i < filters.length - 1; i++) filters[i]!.connect(filters[i + 1]!);
      filters[filters.length - 1]!.connect(ctx.destination);
      for (const d of this.decks) {
        const src = ctx.createMediaElementSource(d.audio);
        const node = ctx.createGain();
        src.connect(node).connect(filters[0]!);
        d.node = node;
      }
      try {
        const an = ctx.createAnalyser();
        an.fftSize = 128;
        an.smoothingTimeConstant = 0.78;
        filters[filters.length - 1]!.connect(an);
        this.analyserNode = an;
      } catch {
        this.analyserNode = null;
      }
      this.ctx = ctx;
      this.filters = filters;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      this.applyEq();
    } catch {
      // WebAudio ishlamadi — oddiy element balandligi bilan davom etamiz
      this.ctx = null;
    }
  }

  private applyEq() {
    if (!this.filters.length) return;
    const gains = EQ_PRESETS[this.prefs.eq] ?? EQ_PRESETS.flat;
    this.filters.forEach((f, i) => {
      f.gain.value = gains[i] ?? 0;
    });
  }

  private apply(d: Deck) {
    const viaWebAudio = Boolean(d.node);
    const norm = normalizationGain(d.gainDb, this.prefs.normalize, viaWebAudio);
    if (d.node) d.node.gain.value = norm;
    d.audio.volume = elementVolume(this.volume, d.fade, norm, viaWebAudio);
    d.audio.muted = this.muted;
  }

  private applyAll() {
    for (const d of this.decks) this.apply(d);
  }

  // ---------- Yuklash ----------

  private reset(d: Deck) {
    d.hls?.destroy();
    d.hls = null;
    d.url = null;
    d.gainDb = null;
    d.keyToken = null;
    d.audio.pause();
    d.audio.removeAttribute('src');
    d.audio.load();
  }

  /** Deckka manba ulash. false — bekor qilindi (yangiroq yuklash boshlangan). */
  private async attach(d: Deck, stream: StreamInfo, token: number): Promise<boolean> {
    d.hls?.destroy();
    d.hls = null;
    d.audio.pause();
    d.url = stream.url;
    d.gainDb = stream.gainDb ?? null;
    d.keyToken = stream.keyToken?.token ?? null;
    const nativeHls = d.audio.canPlayType('application/vnd.apple.mpegurl') !== '';
    if (stream.type === 'hls') {
      const { default: HlsCtor } = await import('hls.js');
      if (token !== this.loadToken) return false;
      if (HlsCtor.isSupported()) {
        const hls = new HlsCtor({
          enableWorker: true,
          maxBufferLength: 30,
          xhrSetup: hlsXhrSetup(undefined, () => d.keyToken),
        });
        d.hls = hls;
        hls.on(HlsCtor.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          const action = hlsFatalAction(data, HlsCtor.ErrorTypes);
          if (action === 'expired') {
            // Imzo muddati o'tgan: qayta urinish (startLoad) foydasiz — yangi havola kerak.
            hls.stopLoad();
            if (this.cur !== d) return;
            if (this.events?.onStreamExpired) this.events.onStreamExpired();
            else this.events?.onError(data.details);
          } else if (action === 'retry') hls.startLoad();
          else if (action === 'recoverMedia') hls.recoverMediaError();
          else if (this.cur === d) this.events?.onError(data.details);
        });
        hls.loadSource(stream.url);
        hls.attachMedia(d.audio);
      } else if (nativeHls) {
        d.audio.src = stream.url;
      } else {
        if (this.cur === d) this.events?.onError('HLS not supported');
        d.url = null;
        return false;
      }
    } else {
      d.audio.src = stream.url;
    }
    return true;
  }

  private finishFade() {
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    this.fadeTimer = null;
    if (this.fadeOut) {
      this.reset(this.fadeOut);
      this.fadeOut.fade = 1;
      this.fadeOut = null;
    }
    this.cur.fade = 1;
    this.apply(this.cur);
  }

  private startFade(from: Deck, to: Deck, seconds: number) {
    this.finishFade();
    this.fadeOut = from;
    const started = performance.now();
    const step = () => {
      const t = (performance.now() - started) / (seconds * 1000);
      const [out, inn] = crossfadeGains(t);
      from.fade = out;
      to.fade = inn;
      this.apply(from);
      this.apply(to);
      if (t >= 1) this.finishFade();
    };
    step();
    this.fadeTimer = setInterval(step, 50);
  }

  private announce(d: Deck) {
    if (Number.isFinite(d.audio.duration)) this.events?.onDuration(d.audio.duration);
    this.events?.onTime(d.audio.currentTime || 0);
  }

  async preload(stream: StreamInfo) {
    if (this.fadeTimer) return; // o'tish davomida zaxira deck band
    const d = this.standby;
    if (d.url === stream.url) return;
    d.fade = 0;
    this.apply(d);
    await this.attach(d, stream, this.loadToken);
  }

  async load(stream: StreamInfo, { autoplay, startAt, crossfadeSec = 0 }: LoadOptions) {
    const token = ++this.loadToken;
    const from = this.cur;
    const next = this.standby;
    const crossfade =
      crossfadeSec > 0 && autoplay && !from.audio.paused && from.url !== null && !startAt;
    this.events?.onBuffering(true);

    if (crossfade) {
      if (next.url !== stream.url && !(await this.attach(next, stream, token))) return;
      if (token !== this.loadToken) return;
      next.fade = 0;
      this.active = 1 - this.active;
      this.apply(next);
      this.announce(next);
      this.startFade(from, next, crossfadeSec);
      await this.play();
      return;
    }

    this.finishFade();
    let target: Deck;
    if (next.url === stream.url) {
      // Gapless: oldindan yuklangan deckka o'tamiz
      this.reset(from);
      this.active = 1 - this.active;
      target = next;
    } else {
      if (next.url) this.reset(next);
      target = from;
      if (!(await this.attach(target, stream, token))) return;
    }
    if (token !== this.loadToken) return;
    target.fade = 1;
    this.apply(target);
    this.announce(target);
    if (startAt) target.audio.currentTime = startAt;
    if (autoplay) await this.play();
  }

  async play() {
    this.ensureGraph();
    try {
      await this.cur.audio.play();
    } catch (e) {
      // Avto-ijro bloklangan yoki yuklash bekor qilingan
      if ((e as DOMException).name !== 'AbortError') this.events?.onPlaying(false);
    }
  }

  pause() {
    // Crossfade davomida pauza — o'tishni darhol yakunlaymiz
    if (this.fadeTimer) this.finishFade();
    this.cur.audio.pause();
  }

  seek(sec: number) {
    if (Number.isFinite(sec)) this.cur.audio.currentTime = Math.max(0, sec);
  }

  setVolume(volume: number, muted: boolean) {
    this.volume = Math.min(1, Math.max(0, volume));
    this.muted = muted;
    this.applyAll();
  }

  stop() {
    this.loadToken++;
    this.finishFade();
    for (const d of this.decks) this.reset(d);
  }
}
