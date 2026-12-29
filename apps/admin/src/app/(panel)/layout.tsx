'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Eye, LogOut, ShieldCheck, ShieldOff } from 'lucide-react';
import {
  AppShell,
  Avatar,
  BrandLockup,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  IdleTimeout,
  LocaleSwitcher,
  MockBanner,
  StepUpProvider,
  ZornavoMark,
  publicEnv,
  type NavGroup,
} from '@zornavo/panel-ui';
import { BUILTIN_ADMIN_ROLES, type BuiltinAdminRole } from '@zornavo/shared';
import { SessionGate, useSession } from '@/components/session';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { NAV } from '@/lib/nav';
import { canAccessSection, sectionForPath } from '@/lib/permissions';
import { navBadge, useDashboardSummary } from '@/lib/pending-counts';

const IDLE_MS = 15 * 60_000;

function Forbidden() {
  const { t } = useT();
  return (
    <Card className="mx-auto mt-10 max-w-lg">
      <EmptyState
        icon={<ShieldOff />}
        title={t('session.forbiddenTitle')}
        description={`${t('session.forbiddenBody')} ${t('session.apiNote')}`}
        action={
          <Button asChild>
            <Link href="/">{t('session.toDashboard')}</Link>
          </Button>
        }
      />
    </Card>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { t } = useT();
  const { me, impersonation, stopImpersonation, logout } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  // Belgilar dashboard kartasi bilan bir manbadan (avval qattiq yozilgan 14/2 edi).
  const pending = useDashboardSummary().data?.pending;
  const groups: NavGroup[] = NAV.map((g) => ({
    id: g.id,
    label: g.label ? t(g.label) : undefined,
    collapsible: !!g.label,
    items: g.items
      .filter((i) => canAccessSection(me, i.id))
      .map((i) => ({
        href: i.href,
        label: t(i.label),
        icon: i.icon,
        exact: i.href === '/',
        keywords: i.keywords,
        badge: navBadge(i.id, pending),
      })),
  })).filter((g) => g.items.length > 0);
  const section = sectionForPath(pathname);
  const allowed = !section || canAccessSection(me, section);
  const roleLabel = me.roleIds
    .map((r) =>
      (BUILTIN_ADMIN_ROLES as readonly string[]).includes(r)
        ? t(`roles.${r as BuiltinAdminRole}`)
        : r,
    )
    .join(', ');

  const banner = (
    <>
      {publicEnv.useMocks && <MockBanner />}
      {impersonation && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-sky-400/30 bg-sky-500/15 px-4 py-2 text-sm text-sky-100"
        >
          <Eye className="size-4 shrink-0" aria-hidden />
          <span>{t('session.impersonating', { name: impersonation.name })}</span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              stopImpersonation();
              router.push(`/users/${impersonation.id}`);
            }}
          >
            {t('session.exitImpersonation')}
          </Button>
        </div>
      )}
    </>
  );

  return (
    <AppShell
      groups={groups}
      brand={
        <Link href="/" className="rounded-lg">
          <BrandLockup product="Admin" />
        </Link>
      }
      brandCollapsed={<ZornavoMark size={30} />}
      banner={banner}
      commands={[
        {
          id: 'logout',
          label: t('common.logout'),
          group: t('common.account'),
          icon: LogOut,
          action: () => void logout(),
        },
      ]}
      topbarRight={
        <>
          <LocaleSwitcher />
          <DropdownMenu>
            <DropdownMenuTrigger className="flex h-11 items-center gap-2 rounded-lg px-1.5 hover:bg-bg-hover sm:pr-3">
              <Avatar name={me.displayName} size={32} />
              <span className="sr-only sm:hidden">{t('common.account')}</span>
              <span className="hidden min-w-0 text-left sm:block">
                <span className="block max-w-40 truncate text-sm font-semibold leading-tight text-fg">
                  {me.displayName}
                </span>
                <span className="block text-xs leading-tight text-fg-subtle">{roleLabel}</span>
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-64">
              <DropdownMenuLabel>{me.email}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => router.push('/account')}>
                <ShieldCheck /> {t('accountSecurity.menu')}
              </DropdownMenuItem>
              <DropdownMenuItem danger onSelect={() => void logout()}>
                <LogOut /> {t('common.logout')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    >
      <IdleTimeout timeoutMs={IDLE_MS} onTimeout={() => void logout()} />
      {allowed ? children : <Forbidden />}
    </AppShell>
  );
}

/**
 * Oldindan qayta tasdiqlash so'raladigan amallar — faqat adminning o'z akkaunti himoyasi. Boshqa amallarda server hal
 * qiladi (`admin_step_up_enabled`, Sozlamalar → Kirish).
 */
const ACCOUNT_ACTIONS = ['2fa.enable', '2fa.disable', 'mfa.recovery_codes'] as const;

/**
 * Qayta tasdiqlash: 2FA yoqilmagan bo'lsa — parol; yoqilgan bo'lsa — autentifikator kodi yoki
 * "Tiklash kodi bilan tasdiqlash" (bir martalik zaxira kod; API uni `totp` usulida qabul qiladi).
 */
function StepUp({ children }: { children: ReactNode }) {
  const api = getApi();
  const { me } = useSession();
  return (
    <StepUpProvider
      method={me.totpEnabled ? 'totp' : 'password'}
      onlyActions={ACCOUNT_ACTIONS}
      mock={publicEnv.useMocks}
      verify={(code, action) => api.stepUp(code, action, me.totpEnabled ? 'totp' : 'password')}
      verifyRecovery={
        me.totpEnabled ? (code, action) => api.stepUp(code, action, 'recovery') : undefined
      }
    >
      {children}
    </StepUpProvider>
  );
}

export default function PanelLayout({ children }: { children: ReactNode }) {
  return (
    <SessionGate>
      <StepUp>
        <Shell>{children}</Shell>
      </StepUp>
    </SessionGate>
  );
}
