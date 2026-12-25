import type { CheckoutProvider, PresalePublicView, TrackSummary } from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useRef } from 'react';
import { Platform } from 'react-native';
import { getInstallId } from '@/auth/deviceId';
import { newIdempotencyKey } from '@/billing/api';
import { playTracks } from '@/features/playback';
import { env } from '@/lib/env';
import { rememberKeyToken } from '@/lib/streamKeyTokens';
import { playerStore } from '@/player';
import { useAuth } from '@/stores/auth';
import { isSafeCheckoutUrl, presaleApi, presaleKeys } from './api';
import { storeAccount, storeBilling } from './billing';
import { runStorePurchase } from './flow';
import { presalePlatform } from './platform';

export const PRESALE_RETURN_URL = 'zornavo://presale/return';

export function usePresaleView(id: string) {
  const authed = useAuth((s) => s.status === 'authed');
  return useQuery({
    queryKey: [...presaleKeys.view(id), authed],
    queryFn: () => presaleApi().view(id, presalePlatform()),
    enabled: Boolean(id),
  });
}

/** 30 soniyalik shifrlangan preview: asosiy pleyerda bitta element (kalit tokeni faqat xotirada). */
export async function playPreview(v: PresalePublicView): Promise<void> {
  if (!v.previewTrack) return;
  const grant = await presaleApi().preview(v.id);
  rememberKeyToken(grant.trackId, grant.keyToken, await getInstallId().catch(() => null));
  const track: TrackSummary & { url: string } = {
    id: grant.trackId,
    title: v.previewTrack.title,
    durationSec: grant.durationSec,
    explicit: false,
    coverUrl: v.album.coverUrl,
    artists: [
      {
        id: v.artist.id,
        name: v.artist.name,
        slug: v.artist.slug ?? '',
        avatarUrl: null,
        verified: false,
      },
    ],
    album: { id: v.album.id, title: v.album.title },
    playCount: 0,
    url: grant.url,
  };
  await playerStore.getState().playQueue([track], 0, { shuffle: false, source: v.album.title });
}

/** Xaridor/jamoa: reliz treklarini odatdagi (shifrlangan, kalit tokenli) oqim orqali ijro etish. */
export async function playPurchased(id: string, title: string): Promise<void> {
  const tracks = await presaleApi().tracks(id);
  await playTracks(tracks, 0, { source: title, shuffle: false });
}

/** Mahalliy to'lov: ilova ichidagi brauzer (bank/hamyon sahifasi) → qaytish ekrani holatni so'raydi. */
export function useLocalCheckout(id: string) {
  const idem = useRef<{ sig: string; key: string } | null>(null);
  return useMutation({
    mutationFn: async (input: { provider: CheckoutProvider; payMoreUzs: number }) => {
      const body = { ...input, platform: presalePlatform() };
      const sig = JSON.stringify(body);
      if (idem.current?.sig !== sig) idem.current = { sig, key: newIdempotencyKey() };
      const r = await presaleApi().checkout(id, body, idem.current.key);
      if (!isSafeCheckoutUrl(r.redirectUrl)) throw new Error('unsafe redirect');
      if (!(env.useMocks && Platform.OS === 'web'))
        await WebBrowser.openAuthSessionAsync(r.redirectUrl, PRESALE_RETURN_URL);
      router.push({
        pathname: '/presale/return',
        params: { purchaseId: r.purchaseId, presaleId: id },
      });
      return r;
    },
  });
}

/** Do'kon orqali xarid (apple_iap / google_play kanali). */
export function useStorePurchase(id: string) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.user?.id ?? null);
  return useMutation({
    mutationFn: async (productId: string) => {
      if (!userId) throw new Error('auth');
      return runStorePurchase(
        { api: presaleApi(), billing: storeBilling() },
        { presaleId: id, productId, account: await storeAccount(userId) },
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: presaleKeys.view(id) }),
  });
}

export function useRemind(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => presaleApi().remind(id, on),
    onSuccess: () => qc.invalidateQueries({ queryKey: presaleKeys.view(id) }),
  });
}
