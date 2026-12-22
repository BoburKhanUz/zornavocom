import type Hls from 'hls.js';
import type { StreamInfo } from '../api/schemas';

export interface EngineEvents {
  onTime(position: number): void;
  onDuration(duration: number): void;
  onPlaying(playing: boolean): void;
  onBuffering(buffering: boolean): void;
  onEnded(): void;
  onError(message: string): void;
}

/** Pleyer store ishlatadigan minimal audio interfeysi (testlarda soxta engine bilan almashtiriladi). */
export interface AudioEngineLike {
  load(stream: StreamInfo, opts: { autoplay: boolean; startAt?: number }): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  seek(sec: number): void;
  setVolume(volume: number, muted: boolean): void;
  stop(): void;
  setListeners(events: EngineEvents): void;
}

/**
 * HTMLAudioElement + hls.js. HLS'ni brauzer o'zi qo'llasa (Safari) native ijro,
 * aks holda hls.js (MSE). Progressive (mp3/aac) fayllar to'g'ridan-to'g'ri.
 */
export class HtmlAudioEngine implements AudioEngineLike {
  readonly audio: HTMLAudioElement;
  private hls: Hls | null = null;
  private events: EngineEvents | null = null;
  private loadToken = 0;

  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.crossOrigin = 'anonymous';
    this.audio.setAttribute('data-zornavo-player', '');
    const a = this.audio;
    a.addEventListener('timeupdate', () => this.events?.onTime(a.currentTime));
    a.addEventListener(
      'durationchange',
      () => Number.isFinite(a.duration) && this.events?.onDuration(a.duration),
    );
    a.addEventListener('playing', () => {
      this.events?.onBuffering(false);
      this.events?.onPlaying(true);
    });
    a.addEventListener('pause', () => this.events?.onPlaying(false));
    a.addEventListener('waiting', () => this.events?.onBuffering(true));
    a.addEventListener('canplay', () => this.events?.onBuffering(false));
    a.addEventListener('ended', () => this.events?.onEnded());
    a.addEventListener('error', () => {
      if (a.error && a.error.code !== MediaError.MEDIA_ERR_ABORTED)
        this.events?.onError(a.error.message || 'media error');
    });
    // Playwright/devtools uchun: DOMga qo'shamiz (ko'rinmaydi)
    a.hidden = true;
    document.body.appendChild(a);
  }

  setListeners(events: EngineEvents) {
    this.events = events;
  }

  private destroyHls() {
    this.hls?.destroy();
    this.hls = null;
  }

  async load(stream: StreamInfo, { autoplay, startAt }: { autoplay: boolean; startAt?: number }) {
    const token = ++this.loadToken;
    this.destroyHls();
    const a = this.audio;
    a.pause();
    this.events?.onBuffering(true);
    const nativeHls = a.canPlayType('application/vnd.apple.mpegurl') !== '';
    if (stream.type === 'hls') {
      const { default: HlsCtor } = await import('hls.js');
      if (token !== this.loadToken) return;
      if (HlsCtor.isSupported()) {
        const hls = new HlsCtor({
          enableWorker: true,
          maxBufferLength: 30,
          xhrSetup: (xhr) => {
            xhr.withCredentials = false;
          },
        });
        this.hls = hls;
        hls.on(HlsCtor.Events.ERROR, (_e, data) => {
          if (!data.fatal) return;
          if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR) hls.startLoad();
          else if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
          else this.events?.onError(data.details);
        });
        hls.loadSource(stream.url);
        hls.attachMedia(a);
      } else if (nativeHls) {
        a.src = stream.url;
      } else {
        this.events?.onError('HLS not supported');
        return;
      }
    } else {
      a.src = stream.url;
    }
    if (startAt) a.currentTime = startAt;
    if (autoplay) await this.play();
  }

  async play() {
    try {
      await this.audio.play();
    } catch (e) {
      // Avto-ijro bloklangan yoki yuklash bekor qilingan
      if ((e as DOMException).name !== 'AbortError') this.events?.onPlaying(false);
    }
  }

  pause() {
    this.audio.pause();
  }

  seek(sec: number) {
    if (Number.isFinite(sec)) this.audio.currentTime = Math.max(0, sec);
  }

  setVolume(volume: number, muted: boolean) {
    this.audio.volume = Math.min(1, Math.max(0, volume));
    this.audio.muted = muted;
  }

  stop() {
    this.loadToken++;
    this.destroyHls();
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }
}
