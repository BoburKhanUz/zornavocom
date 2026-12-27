'use client';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  BellRing,
  Clapperboard,
  Disc3,
  FileSignature,
  Inbox,
  LayoutDashboard,
  LogOut,
  Mic2,
  MessageSquare,
  Repeat,
  Settings,
  ShieldCheck,
  Sparkles,
  Upload,
  UserCircle2,
  Users,
  Wallet,
} from 'lucide-react';
import {
  AppShell,
  Avatar,
  Button,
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
  const { user, ctx, mode, can, hasBothCabinets, limited } = useSession();
  const api = getApi();
  // Nishonlar (badge): javobsiz izohlar, imzolanmagan shartnomalar, kutilayotgan takliflar — sahifalar bilan bir xil kesh kalitlari.
  const comments = useQuery({
    queryKey: ['comments'],
    queryFn: () => api.comments(),
    enabled: mode === 'artist' && !limited,
    staleTime: 60_000,
  });
  const contracts = useQuery({
    queryKey: ['contracts'],
    queryFn: () => api.contracts(),
    enabled: !limited,
    staleTime: 60_000,
  });
  // Artist va xodim takliflari (bitta ro'yxat) — nishon har ikki kabinetda.
  const invitations = useQuery({
    queryKey: ['my-invitations'],
    queryFn: () => api.myInvitations(),
    staleTime: 60_000,
  });
  const count = (n: number | undefined) => (n ? n : undefined);
  const badges = {
    comments: count(comments.data?.filter((c) => !c.reply).length),
    contracts: count(contracts.data?.filter((c) => c.status === 'pending').length),
    invitations: count(
      invitations.data?.filter(
        (i) =>
          i.status === 'pending' &&
          (mode === 'label' || i.type === 'artist' || !user.roles.includes('label_member')),
      ).length,
    ),
  };
  const groups: NavGroup[] =
    mode === 'artist'
      ? [
          {
            id: 'main',
            items: [{ href: '/', label: t('nav.dashboard'), icon: LayoutDashboard, exact: true }],
          },
          {
            id: 'content',
            label: t('nav.groupContent'),
            items: [
              { href: '/releases', label: t('nav.releases'), icon: Disc3 },
              ...(can('release.upload')
                ? [{ href: '/releases/new', label: t('nav.upload'), icon: Upload, exact: true }]
                : []),
              { href: '/lyrics', label: t('nav.lyrics'), icon: Mic2 },
              { href: '/videos', label: t('nav.videos'), icon: Clapperboard },
              { href: '/ringtones', label: t('nav.ringtones'), icon: BellRing },
              { href: '/presales', label: t('presale.nav'), icon: Sparkles },
            ],
          },
          {
            id: 'audience',
            label: t('nav.groupAudience'),
            items: [
              { href: '/profile', label: t('nav.profile'), icon: UserCircle2 },
              {
                href: '/comments',
                label: t('nav.comments'),
                icon: MessageSquare,
                badge: badges.comments,
              },
            ],
          },
          {
            id: 'business',
            label: t('nav.groupBusiness'),
            items: [
              { href: '/revenue', label: t('nav.revenue'), icon: Wallet },
              {
                href: '/contracts',
                label: t('nav.contracts'),
                icon: FileSignature,
                badge: badges.contracts,
              },
              {
                href: '/invitations',
                label: t('nav.invitations'),
                icon: Inbox,
                badge: badges.invitations,
              },
            ],
          },
        ]
      : [
          {
            id: 'main',
            items: [{ href: '/', label: t('nav.dashboard'), icon: BarChart3, exact: true }],
          },
          {
            id: 'content',
            label: t('nav.groupContent'),
            items: [
              { href: '/releases', label: t('nav.releases'), icon: Disc3 },
              ...(can('release.uploadOnBehalf')
                ? [{ href: '/releases/new', label: t('nav.upload'), icon: Upload, exact: true }]
                : []),
              { href: '/lyrics', label: t('nav.lyrics'), icon: Mic2 },
              { href: '/videos', label: t('nav.videos'), icon: Clapperboard },
              { href: '/ringtones', label: t('nav.ringtones'), icon: BellRing },
              { href: '/presales', label: t('presale.nav'), icon: Sparkles },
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
              {
                href: '/contracts',
                label: t('nav.contracts'),
                icon: FileSignature,
                badge: badges.contracts,
              },
              {
                href: '/invitations',
                label: t('invitationsX.navLabel'),
                icon: Inbox,
                badge: badges.invitations,
              },
            ],
          },
        ];
  groups.push({
    id: 'account',
    label: t('nav.account'),
    items: [{ href: '/settings', label: t('nav.settings'), icon: Settings }],
  });

  const logout = async () => {
    await api.logout().catch(() => undefined);
    window.location.href = '/login';
  };
  const other = mode === 'artist' ? 'label' : 'artist';
  const displayName =
    mode === 'label'
      ? (ctx.label?.name ?? user.displayName)
      : (ctx.artist?.name ?? user.displayName);

  if (limited) {
    // Rolsiz foydalanuvchi: faqat taklifni qabul qilish sahifasi (menyusiz, oddiy sarlavha bilan).
    return (
      <div className="min-h-dvh">
        {publicEnv.useMocks && <MockBanner />}
        <header className="flex h-16 items-center justify-between gap-3 border-b border-line px-4 sm:px-8">
          <BrandLockup product="Studio" />
          <div className="flex items-center gap-2">
            <LocaleSwitcher />
            <Button variant="ghost" size="sm" onClick={logout}>
              <LogOut /> <span className="hidden sm:inline">{t('common.logout')}</span>
            </Button>
          </div>
        </header>
        <main className="mx-auto max-w-3xl px-4 py-8 sm:py-10">{children}</main>
      </div>
    );
  }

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
        ...(hasBothCabinets
          ? [
              {
                id: 'switch',
                label: other === 'label' ? t('nav.switchToLabel') : t('nav.switchToArtist'),
                group: t('nav.account'),
                icon: Repeat,
                action: () =>
                  (window.location.href = cabinetUrl(
                    other,
                    window.location.host,
                    window.location.protocol,
                  )),
              },
            ]
          : []),
        {
          id: 'logout',
          label: t('common.logout'),
          group: t('nav.account'),
          icon: LogOut,
          action: logout,
        },
      ]}
      topbarRight={
        <>
          <LocaleSwitcher />
          <DropdownMenu>
            <DropdownMenuTrigger className="flex h-11 items-center gap-2 rounded-lg px-1.5 hover:bg-bg-hover sm:pr-3">
              <Avatar name={displayName} size={32} />
              <span className="sr-only sm:hidden">{t('common.account')}</span>
              <span className="hidden min-w-0 text-left sm:block">
                <span className="block max-w-40 truncate text-sm font-semibold leading-tight text-fg">
                  {displayName}
                </span>
                <span className="block text-xs leading-tight text-fg-subtle">
                  {mode === 'artist' ? t('app.artistCabinet') : t('app.labelCabinet')}
                </span>
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-64">
              <DropdownMenuLabel>
                {t('user.signedInAs', { name: user.displayName })}
              </DropdownMenuLabel>
              {hasBothCabinets && (
                <DropdownMenuItem
                  onSelect={() =>
                    (window.location.href = cabinetUrl(
                      other,
                      window.location.host,
                      window.location.protocol,
                    ))
                  }
                >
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

/**
 * Qayta tasdiqlash: 2FA o'chiq akkaunt — SMS kod; 2FA yoqilgan — autentifikator kodi (API bunday akkauntda SMS'ni
 * `STEP_UP_REQUIRES_TOTP` bilan rad etadi) yoki "Tiklash kodi bilan tasdiqlash" — bir martalik zaxira kod.
 */
function StepUp({ children }: { children: ReactNode }) {
  const api = getApi();
  const { ctx } = useSession();
  const totp = ctx.totpEnabled;
  return (
    <StepUpProvider
      method={totp ? 'totp' : 'sms'}
      mock={publicEnv.useMocks}
      onRequest={totp ? undefined : () => void api.requestStepUpSms().catch(() => undefined)}
      verify={(code, action) => api.stepUp(code, action, totp ? 'totp' : 'sms')}
      verifyRecovery={totp ? (code, action) => api.stepUp(code, action, 'recovery') : undefined}
    >
      {children}
    </StepUpProvider>
  );
}

export default function CabinetLayout({ children }: { children: ReactNode }) {
  return (
    <SessionGate>
      <StepUp>
        <Shell>{children}</Shell>
      </StepUp>
    </SessionGate>
  );
}
