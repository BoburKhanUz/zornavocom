'use client';

import { MotionConfig } from 'motion/react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { AdPlayerOverlay } from '@/components/ads/ad-player-overlay';
import { GuestGateScreen, useGuestGate } from '@/components/auth/guest-gate';
import { LoginModal } from '@/components/auth/login-modal';
import { MfaModal } from '@/components/auth/mfa-modal';
import { FullPlayer } from '@/components/player/full-player';
import { MiniPlayer, PlayerBar } from '@/components/player/player-bar';
import { PlayerController } from '@/components/player/player-controller';
import { ShortcutsDialog } from '@/components/player/shortcuts';
import { RadioController } from '@/components/social/radio';
import { OqimController } from '@/components/oqim/oqim-controller';
import { QueuePanel } from '@/components/player/queue-panel';
import { CreatePlaylistDialog } from '@/components/playlist/create-playlist-dialog';
import { CommandPalette } from '@/components/search/command-palette';
import { TrackContextMenuHost } from '@/components/track/track-menu';
import { AppPromo } from '@/components/listener/app-promo';
import { CookieNotice } from '@/components/legal/cookie-notice';
import { LegalUpdateBanner } from '@/components/legal/legal-update-banner';
import { MaintenanceBanner } from '@/components/listener/maintenance-banner';
import { PlayReporter } from '@/components/listener/play-reporter';
import { SiteFooter } from '@/components/legal/site-footer';
import { cn } from '@/lib/utils/cn';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { usePlayer } from '@/stores/player-instance';
import { Header } from './header';
import { MobileNav } from './mobile-nav';
import { RouteFocus } from './route-focus';
import { Sidebar } from './sidebar';
import { OverloadedNotice } from './overloaded-notice';
import { Toaster } from './toaster';
import { FreeTierSync } from '@/components/premium/free-tier-sync';
import { PremiumUpsellSheet } from '@/components/premium/premium-upsell-sheet';

export function AppShell({ children }: { children: ReactNode }) {
  const t = useTranslations('a11y');
  const collapsed = useSettings((s) => s.sidebarCollapsed);
  const queueOpen = useUi((s) => s.queueOpen);
  const hasTrack = usePlayer((s) => s.index >= 0);
  // "Faqat akkaunt bilan" rejimi: mehmonga hech qanday tinglovchi sahifasi ko'rsatilmaydi (huquqiy sahifalardan tashqari).
  const gate = useGuestGate();
  if (gate !== 'open') return <GuestGateScreen />;

  return (
    <MotionConfig reducedMotion="user">
      <a
        href="#main"
        className="fixed left-3 top-3 z-[100] -translate-y-20 rounded-lg bg-accent px-4 py-2 font-semibold text-on-accent transition-transform focus:translate-y-0"
      >
        {t('skipToContent')}
      </a>
      <Sidebar />
      <div
        className={cn(
          'min-h-dvh transition-[padding] duration-300 ease-out md:pl-[var(--sidebar-w-collapsed)] md:pb-[var(--player-h)]',
          collapsed ? 'lg:pl-[var(--sidebar-w-collapsed)]' : 'lg:pl-[var(--sidebar-w)]',
          queueOpen && 'xl:pr-[360px]',
          hasTrack
            ? 'pb-[calc(var(--mobile-nav-h)+var(--mini-player-h)+env(safe-area-inset-bottom)+16px)]'
            : 'pb-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom)+8px)]',
        )}
      >
        <AppPromo />
        <Header />
        <MaintenanceBanner />
        <LegalUpdateBanner />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1680px] outline-none">
          {children}
        </main>
        <SiteFooter />
      </div>
      <QueuePanel />
      <PlayerBar />
      <MiniPlayer />
      <AdPlayerOverlay />
      <MobileNav />
      <FullPlayer />
      <LoginModal />
      <MfaModal />
      <CreatePlaylistDialog />
      <CommandPalette />
      <TrackContextMenuHost />
      <Toaster />
      <OverloadedNotice />
      <CookieNotice />
      <ShortcutsDialog />
      <PlayerController />
      <RouteFocus />
      <RadioController />
      <OqimController />
      <PlayReporter />
      <FreeTierSync />
      <PremiumUpsellSheet />
    </MotionConfig>
  );
}
