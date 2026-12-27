import {
  adsAllowed,
  isSafeAdClickUrl,
  type PlayerEntitlements,
  type ServedAd,
} from '@zornavo/shared';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { adSkippableAt, type PlayerStore } from '@/player/store';
import type { QueueItem } from '@/player/types';
import type { MobileAdsApi } from './api';

export interface MobileAdState {
  /** Bepul foydalanuvchi va reklama yoqilgan (server huquqlaridan). */
  allowed: boolean;
  /** Necha trekdan keyin audio reklama (serverdagi `ad_frequency_tracks`). */
  frequency: number | null;
  /** Hozir ijro etilayotgan reklama. */
  current: ServedAd | null;
}

export interface MobileAdController {
  store: StoreApi<MobileAdState>;
  applyEntitlements(e: PlayerEntitlements | null): void;
  /** Reklama o'tkazilishi mumkinmi (kreativ `skippableAfterMs` dan keyin). */
  canSkip(): boolean;
  skip(): Promise<void>;
  click(ad: ServedAd): Promise<void>;
  trackView(ad: ServedAd, viewedMs: number): Promise<void>;
  /** Pleyer store'ga ulanish; qaytaradi — uzish funksiyasi. */
  attach(player: PlayerStore): () => void;
}

export interface MobileAdDeps {
  api: () => MobileAdsApi;
  openUrl: (url: string) => void;
  /** Reklama boshlanganda (masalan, to'liq pleyerni yopish). */
  onStart?: () => void;
  now?: () => number;
}

/**
 * Mobil audio reklama: navbat oldindan yuklangani uchun (native fon ijrosi) reklama trek sifatida navbatga
 * joriy trekdan keyin qo'yiladi va ijrodan so'ng olib tashlanadi. Chastota serverdan (`adFrequencyTracks`),
 * server `GET /ads/next` da o'z hisoblagichini ham tekshiradi; impression doim yuboriladi (hisoblagich nolga).
 */
export function createMobileAdController(deps: MobileAdDeps): MobileAdController {
  const store = createStore<MobileAdState>()(() => ({
    allowed: false,
    frequency: null,
    current: null,
  }));
  const now = deps.now ?? Date.now;
  const viewed = new Set<string>();
  let player: PlayerStore | null = null;
  let tracksSince = 0;
  let inserting = false;
  let startedAt = 0;
  let skipped = false;
  /** Chastota yetdi, lekin joriy trekdan keyin trek yo'q — reklama keyingi trek qo'shilganda qo'yiladi. */
  let pending = false;
  /** Navbat reklama bilan tugadi → oldingi trekka (ijrosiz) qaytilmoqda: bu o'tish trek sifatida sanalmaydi. */
  let parking = false;

  const send = (p: Promise<unknown>) => void p.catch(() => undefined);

  async function insertAd(p: PlayerStore) {
    if (inserting) return;
    inserting = true;
    try {
      const r = await deps.api().next('audio_skip');
      const ad = r.ad;
      if (!ad || ad.format !== 'audio' || !ad.mediaUrl || !/^https?:\/\//.test(ad.mediaUrl)) return;
      tracksSince = 0;
      const item: QueueItem = {
        id: `ad:${ad.creativeId}`,
        key: '',
        url: ad.mediaUrl,
        title: ad.title ?? '',
        durationSec: Math.round((ad.durationMs ?? 30_000) / 1000),
        explicit: false,
        coverUrl: null,
        artists: [],
        album: null,
        playCount: 0,
        ad,
      };
      await p.getState().playNext(item);
    } catch {
      // Reklama olinmasa ijro davom etadi.
    } finally {
      inserting = false;
    }
  }

  /** Joriy trekdan keyin ijro davom etadimi (reklama "treklar orasida" — navbat oxirida qo'yilmaydi). */
  const hasNext = (s: ReturnType<PlayerStore['getState']>) =>
    s.index >= 0 && (s.index + 1 < s.queue.length || (s.repeat === 'all' && s.queue.length > 1));

  function onChange(
    s: ReturnType<PlayerStore['getState']>,
    prev: ReturnType<PlayerStore['getState']>,
  ) {
    const cur = s.index >= 0 ? s.queue[s.index] : undefined;
    // Navbat reklama bilan tugadi (masalan, reklama qo'yilgach keyingi treklar navbatdan olib tashlandi): reklama
    // tugagan hisoblanadi, pleyer oldingi trekka ijrosiz qaytadi — aks holda "Reklama" paneli abadiy qolib ketardi.
    if (s.status === 'ended' && prev.status !== 'ended' && cur?.ad && player) {
      const idx = s.index;
      if (idx > 0) {
        parking = true;
        send(
          player
            .getState()
            .cue(idx - 1)
            .finally(() => (parking = false)),
        );
      } else {
        // Navbatda faqat reklama qolgan: navbat tozalanadi (impression — quyidagi "reklama tugadi" tarmog'ida).
        send(player.getState().reset());
      }
      return;
    }
    // Kechiktirilgan reklama: navbatga trek qo'shildi va endi joriy trekdan keyin ijro davom etadi.
    if (pending && s.queue !== prev.queue && cur && !cur.ad && hasNext(s) && player) {
      pending = false;
      void insertAd(player);
    }
    if (s.index === prev.index && s.queue === prev.queue) return;
    const before = prev.index >= 0 ? prev.queue[prev.index] : undefined;
    if (before?.key === cur?.key) return;
    // Reklama tugadi yoki o'tkazildi → impression va navbatdan olib tashlash.
    if (before?.ad) {
      const ad = before.ad;
      const viewedMs = Math.min(now() - startedAt, 3_600_000);
      send(deps.api().impression({ token: ad.token, viewedMs, completed: !skipped, skipped }));
      skipped = false;
      store.setState({ current: null });
      const idx = s.queue.findIndex((q) => q.key === before.key);
      if (idx >= 0 && idx !== s.index && player) send(player.getState().removeFromQueue(idx));
    }
    if (!cur) return;
    if (cur.ad) {
      startedAt = now();
      store.setState({ current: cur.ad });
      deps.onStart?.();
      return;
    }
    if (parking) return;
    const { allowed, frequency } = store.getState();
    if (!allowed || !frequency) return;
    tracksSince++;
    if (tracksSince < frequency || !player) return;
    // Navbatdagi oxirgi trek: reklama shu yerda qo'yilsa navbat reklama bilan tugaydi — keyingi trek kutiladi.
    if (hasNext(s)) void insertAd(player);
    else pending = true;
  }

  function canSkip(): boolean {
    if (!player || !store.getState().current) return false;
    const s = player.getState();
    const item = s.index >= 0 ? s.queue[s.index] : undefined;
    return Boolean(item?.ad) && adSkippableAt(item, s.position);
  }

  async function skip(): Promise<void> {
    if (!canSkip() || !player) return;
    skipped = true;
    // Skip limiti sarflanmaydi (foydalanuvchi trekni emas, reklamani o'tkazdi).
    await player.getState().next();
  }

  return {
    store,
    applyEntitlements(e) {
      store.setState({ allowed: adsAllowed(e), frequency: e?.adFrequencyTracks ?? null });
      if (!adsAllowed(e)) pending = false;
    },
    canSkip,
    skip,
    async click(ad) {
      const r = await deps
        .api()
        .click(ad.token)
        .catch(() => null);
      const url = r?.clickUrl ?? ad.clickUrl;
      if (isSafeAdClickUrl(url)) deps.openUrl(url);
    },
    async trackView(ad, viewedMs) {
      if (viewed.has(ad.token)) return;
      viewed.add(ad.token);
      await deps
        .api()
        .impression({
          token: ad.token,
          viewedMs: Math.round(viewedMs),
          completed: true,
          skipped: false,
        })
        .catch(() => undefined);
    },
    attach(p) {
      player = p;
      const unsub = p.subscribe(onChange);
      // Lock screen / quloqchin / Bluetooth: reklama vaqtida "keyingi" faqat kreativ ruxsat bergach (skippableAfterMs,
      // serverdan) reklamani o'tkazadi — skip limiti sarflanmaydi va impression `skipped` bo'ladi; "oldingi" va surish
      // e'tiborsiz qoldiriladi (reklama erta tugamaydi). Play/pause — odatdagidek.
      p.getState().setRemoteInterceptor((action) => {
        const s = p.getState();
        const cur = s.index >= 0 ? s.queue[s.index] : undefined;
        if (!cur?.ad) return false;
        if (action === 'next') {
          if (canSkip()) void skip();
          return true;
        }
        return action === 'previous' || action === 'seek';
      });
      return () => {
        unsub();
        p.getState().setRemoteInterceptor(null);
        player = null;
      };
    },
  };
}
