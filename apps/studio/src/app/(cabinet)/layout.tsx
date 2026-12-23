'use client';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, BellRing, Clapperboard, Disc3, FileSignature, Inbox, LayoutDashboard, LogOut, Mic2, MessageSquare, Repeat, Settings, ShieldCheck, Upload, UserCircle2, Users, Wallet } from 'lucide-react';
import {
  AppShell,
  Avatar,
  BrandLockup,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  LocaleSwitcher,
  MockBanner,
  StepUpProvider,
  ZornavoMark,
  publicEnv,
  type NavGroup,
} from '@zornavo/panel-ui';
import Link from 'next/link';
import { SessionGate, useSession } from '@/components/session';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { cabinetUrl } from '@/lib/mode';

function Shell({ children }: { children: ReactNode }) {
  const { t } = useT();
  const { user, ctx, mode, can, hasBothCabinets } = useSession();
  const api = getApi();
  // Nishonlar (badge): javobsiz izohlar, imzolanmagan shartnomalar, kutilayotgan takliflar — sahifalar bilan bir xil kesh kalitlari.
  const comments = useQuery({ queryKey: ['comments'], queryFn: () => api.comments(), enabled: mode === 'artist', staleTime: 60_000 });
  const contracts = useQuery({ queryKey: ['contracts'], queryFn: () => api.contracts(), staleTime: 60_000 });
  const invitations = useQuery({ queryKey: ['invitations'], queryFn: () => api.invitations(), enabled: mode === 'artist', staleTime: 60_000 });
  const count = (n: number | undefined) => (n ? n : undefined);
  const badges = {
    comments: count(comments.data?.filter((c) => !c.reply).length),
    contracts: count(contracts.data?.filter((c) => c.status === 'pending').length),
    invitations: count(invitations.data?.filter((i) => i.status === 'pending').length),
  };
  const groups: NavGroup[] =
    mode === 'artist'
      ? [
          { id: 'main', items: [{ href: '/', label: t('nav.dashboard'), icon: LayoutDashboard, exact: true }] },
          {
            id: 'content',
            label: t('nav.groupContent'),
            items: [
              { href: '/releases', label: t('nav.releases'), icon: Disc3 },
              ...(can('release.upload') ? [{ href: '/releases/new', label: t('nav.upload'), icon: Upload, exact: true }] : []),
              { href: '/lyrics', label: t('nav.lyrics'), icon: Mic2 },
              { href: '/videos', label: t('nav.videos'), icon: Clapperboard },
              { href: '/ringtones', label: t('nav.ringtones'), icon: BellRing },
            ],
          },
          {
            id: 'audience',
            label: t('nav.groupAudience'),
            items: [
              { href: '/profile', label: t('nav.profile'), icon: UserCircle2 },
              { href: '/comments', label: t('nav.comments'), icon: MessageSquare, badge: badges.comments },
            ],
          },
          {
            id: 'business',
            label: t('nav.groupBusiness'),
            items: [
              { href: '/revenue', label: t('nav.revenue'), icon: Wallet },
              { href: '/contracts', label: t('nav.contracts'), icon: FileSignature, badge: badges.contracts },
              { href: '/invitations', label: t('nav.invitations'), icon: Inbox, badge: badges.invitations },
            ],
          },
        ]
      : [
          { id: 'main', items: [{ href: '/', label: t('nav.dashboard'), icon: BarChart3, exact: true }] },
          {
            id: 'content',
            label: t('nav.groupContent'),
            items: [
              { href: '/releases', label: t('nav.releases'), icon: Disc3 },
              ...(can('release.uploadOnBehalf') ? [{ href: '/releases/new', label: t('nav.upload'), icon: Upload, exact: true }] : []),
              { href: '/lyrics', label: t('nav.lyrics'), icon: Mic2 },
              { href: '/videos', label: t('nav.videos'), icon: Clapperboard },
              { href: '/ringtones', label: t('nav.ringtones'), icon: BellRing },
            ],
          },
          {
            id: 'label',
            label: t('nav.groupLabel'),
            items: [
              { href: '/roster', label: t('nav.roster'), icon: Mic2 },
              { href: '/team', label: t('nav.team'), icon: Users },
            ],
          },
          {
            id: 'business',
            label: t('nav.groupBusiness'),
            items: [
              { href: '/revenue', label: t('nav.revenue'), icon: Wallet },
              { href: '/contracts', label: t('nav.contracts'), icon: FileSignature, badge: badges.contracts },
            ],
          },
        ];
  groups.push({ id: 'account', label: t('nav.account'), items: [{ href: '/settings', label: t('nav.settings'), icon: Settings }] });

  const logout = async () => {
    await api.logout().catch(() => undefined);
    window.location.href = '/login';
  };
  const other = mode === 'artist' ? 'label' : 'artist';
  const displayName = mode === 'label' ? (ctx.label?.name ?? user.displayName) : (ctx.artist?.name ?? user.displayName);

  return (
    <AppShell
      groups={groups}
      brand={
        <Link href="/" className="rounded-lg">
          <BrandLockup product={mode === 'artist' ? 'Artist' : 'Leybl'} />
        </Link>
      }
      brandCollapsed={<ZornavoMark size={30} />}
      banner={publicEnv.useMocks ? <MockBanner /> : undefined}
      commands={[
        ...(hasBothCabinets ? [{ id: 'switch', label: other === 'label' ? t('nav.switchToLabel') : t('nav.switchToArtist'), group: t('nav.account'), icon: Repeat, action: () => (window.location.href = cabinetUrl(other, window.location.host, window.location.protocol)) }] : []),
        { id: 'logout', label: t('common.logout'), group: t('nav.account'), icon: LogOut, action: logout },
      ]}
      topbarRight={
        <>
          <LocaleSwitcher />
          <DropdownMenu>
            <DropdownMenuTrigger className="flex h-11 items-center gap-2 rounded-lg px-1.5 hover:bg-bg-hover sm:pr-3" aria-label={t('common.account')}>
              <Avatar name={displayName} size={32} />
              <span className="hidden min-w-0 text-left sm:block">
                <span className="block max-w-40 truncate text-sm font-semibold leading-tight text-fg">{displayName}</span>
                <span className="block text-xs leading-tight text-fg-subtle">{mode === 'artist' ? t('app.artistCabinet') : t('app.labelCabinet')}</span>
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-64">
              <DropdownMenuLabel>{t('user.signedInAs', { name: user.displayName })}</DropdownMenuLabel>
              {hasBothCabinets && (
                <DropdownMenuItem onSelect={() => (window.location.href = cabinetUrl(other, window.location.host, window.location.protocol))}>
                  <Repeat /> {other === 'label' ? t('nav.switchToLabel') : t('nav.switchToArtist')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem asChild>
                <Link href="/settings">
                  <ShieldCheck /> {t('nav.settings')}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem danger onSelect={logout}>
                <LogOut /> {t('common.logout')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    >
      {children}
    </AppShell>
  );
}

export default function CabinetLayout({ children }: { children: ReactNode }) {
  const api = getApi();
  return (
    <SessionGate>
      <StepUpProvider method="sms" mock={publicEnv.useMocks} onRequest={() => void api.requestStepUpSms().catch(() => undefined)} verify={(code, action) => api.stepUp(code, action)}>
        <Shell>{children}</Shell>
      </StepUpProvider>
    </SessionGate>
  );
}
