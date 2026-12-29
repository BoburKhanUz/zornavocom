'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState, type ComponentType } from 'react';
import { useAuth } from '@/stores/auth';
import { useContextMenu } from '@/stores/context-menu';
import { useFreeTier } from '@/stores/free-tier';
import { useUi } from '@/stores/ui';

/**
 * Yopiq turadigan oynalar (navbat, to'liq pleyer, kirish, qidiruv, menyu...). Kodi sahifa bilan birga yuklanmaydi:
 * foydalanuvchining birinchi harakatida oldindan olinadi, komponent esa birinchi ochilishda o'rnatiladi va shundan keyin
 * qoladi (yopilish animatsiyasi va holati saqlanadi).
 */
const loaders = {
  queue: () => import('@/components/player/queue-panel').then((x) => x.QueuePanel),
  fullPlayer: () => import('@/components/player/full-player').then((x) => x.FullPlayer),
  login: () => import('@/components/auth/login-modal').then((x) => x.LoginModal),
  mfa: () => import('@/components/auth/mfa-modal').then((x) => x.MfaModal),
  createPlaylist: () =>
    import('@/components/playlist/create-playlist-dialog').then((x) => x.CreatePlaylistDialog),
  palette: () => import('@/components/search/command-palette').then((x) => x.CommandPalette),
  trackMenu: () => import('@/components/track/track-menu').then((x) => x.TrackContextMenuHost),
  shortcuts: () => import('@/components/player/shortcuts').then((x) => x.ShortcutsDialog),
  upsell: () =>
    import('@/components/premium/premium-upsell-sheet').then((x) => x.PremiumUpsellSheet),
};

const QueuePanel = dynamic(loaders.queue, { ssr: false });
const FullPlayer = dynamic(loaders.fullPlayer, { ssr: false });
const LoginModal = dynamic(loaders.login, { ssr: false });
const MfaModal = dynamic(loaders.mfa, { ssr: false });
const CreatePlaylistDialog = dynamic(loaders.createPlaylist, { ssr: false });
const CommandPalette = dynamic(loaders.palette, { ssr: false });
const TrackContextMenuHost = dynamic(loaders.trackMenu, { ssr: false });
const ShortcutsDialog = dynamic(loaders.shortcuts, { ssr: false });
const PremiumUpsellSheet = dynamic(loaders.upsell, { ssr: false });

function OnceOpen({ open, as: Overlay }: { open: boolean; as: ComponentType }) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  return mounted ? <Overlay /> : null;
}

const FIRST_ACTIONS = ['pointermove', 'pointerdown', 'touchstart', 'keydown', 'scroll'] as const;

function usePreloadOnFirstAction() {
  useEffect(() => {
    const stop = () => FIRST_ACTIONS.forEach((e) => window.removeEventListener(e, start));
    // Tarmoq xatosi shu yerda jim: oyna ochilganda qayta so'raladi.
    const start = () => {
      stop();
      for (const load of Object.values(loaders)) void load().catch(() => undefined);
    };
    FIRST_ACTIONS.forEach((e) => window.addEventListener(e, start, { passive: true }));
    return stop;
  }, []);
}

/** Pleyerdan oldin chiziladigan navbat paneli (qatlamlar tartibi o'zgarmasin). */
export function LazyQueuePanel() {
  return <OnceOpen open={useUi((s) => s.queueOpen)} as={QueuePanel} />;
}

export function LazyOverlays() {
  usePreloadOnFirstAction();
  const ui = useUi();
  const mfa = useAuth((s) => s.mfaPending);
  const menu = useContextMenu((s) => s.open);
  const upsell = useFreeTier((s) => !!s.upsell);
  return (
    <>
      <OnceOpen open={ui.fullPlayerOpen} as={FullPlayer} />
      <OnceOpen open={ui.loginOpen} as={LoginModal} />
      <OnceOpen open={mfa} as={MfaModal} />
      <OnceOpen open={ui.createPlaylistOpen} as={CreatePlaylistDialog} />
      <OnceOpen open={ui.paletteOpen} as={CommandPalette} />
      <OnceOpen open={menu} as={TrackContextMenuHost} />
      <OnceOpen open={ui.shortcutsOpen} as={ShortcutsDialog} />
      <OnceOpen open={upsell} as={PremiumUpsellSheet} />
    </>
  );
}
