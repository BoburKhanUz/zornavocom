'use client';
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ApiRequestError, Skeleton, ZornavoMark } from '@zornavo/panel-ui';
import {
  isApplicationPending,
  type PublisherScope,
  type StudioContextResponse,
  type UserMe,
} from '@zornavo/shared';
import { getApi } from '@/lib/api';
import { cabinetUrl, type StudioMode } from '@/lib/mode';
import {
  can as canDo,
  decideAccess,
  type StudioAction,
  type StudioContext,
} from '@/lib/permissions';
import { useMode } from './root-providers';
import { useT } from '@/lib/i18n';
import { setObservabilityUser } from '@/lib/observability';

interface Session {
  user: UserMe;
  ctx: StudioContextResponse;
  mode: StudioMode;
  /** `scope` — san'atkor rejimida leybl id ('independent'/'all' yoki bo'sh — o'z relizlari). */
  can: (a: StudioAction, scope?: PublisherScope) => boolean;
  permCtx: StudioContext;
  hasBothCabinets: boolean;
  /** Joriy kabinet uchun roli yo'q foydalanuvchi (faqat taklifni qabul qilish sahifasi ochiladi). */
  limited: boolean;
}

/** Rolsiz ham ochiladigan sahifalar: taklif havolasi (`/invitations?token=`) — yangi xodim yoki boshqa kabinet egasi. */
export const ROLELESS_PATHS = ['/invitations'];
export const isRolelessPath = (path: string | null) =>
  !!path && ROLELESS_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

/** Ariza holati onboarding sahifasiga yo'naltiradimi: tekshiruvda, tuzatish kerak yoki rad etilgan (qayta topshirish). */
export function applicationNeedsOnboarding(status: string | null | undefined): boolean {
  return (
    isApplicationPending(status as never) || status === 'needs_changes' || status === 'rejected'
  );
}

const SessionCtx = createContext<Session | null>(null);
export function useSession(): Session {
  const s = useContext(SessionCtx);
  if (!s) throw new Error('SessionGate topilmadi');
  return s;
}

export function useSessionQueries() {
  const api = getApi();
  const me = useQuery({ queryKey: ['me'], queryFn: () => api.me(), retry: false });
  const ctx = useQuery({
    queryKey: ['studio-context'],
    queryFn: () => api.context(),
    retry: false,
    enabled: me.isSuccess,
  });
  return { me, ctx };
}

function FullPageLoader() {
  const { t } = useT();
  return (
    <div
      className="flex min-h-dvh flex-col items-center justify-center gap-4"
      role="status"
      aria-label={t('common.loading')}
    >
      <ZornavoMark size={44} className="animate-pulse" />
      <Skeleton className="h-2 w-32" />
    </div>
  );
}

/** Kabinetga kirishni tekshiradi: sessiya, rol va rejim mosligi. Noto'g'ri rol — boshqa kabinetga yoki "ruxsat yo'q" sahifasiga. */
export function SessionGate({ children }: { children: ReactNode }) {
  const mode = useMode();
  const router = useRouter();
  const pathname = usePathname();
  const roleless = isRolelessPath(pathname);
  const { me, ctx } = useSessionQueries();
  const decision =
    me.data && ctx.data
      ? decideAccess(mode, me.data.roles, applicationNeedsOnboarding(ctx.data.application?.status))
      : null;
  // Taklif sahifasida rolsiz foydalanuvchi ham qoladi (boshqa kabinetga/onboarding'ga yo'naltirilmaydi).
  const allowed = decision?.kind === 'allow' || (decision !== null && roleless);

  useEffect(() => {
    if (me.error instanceof ApiRequestError && me.error.status === 401) router.replace('/login');
  }, [me.error, router]);
  // Xatolarni kuzatish: faqat ichki foydalanuvchi id.
  const userId = me.data?.id;
  useEffect(() => setObservabilityUser(userId ?? null), [userId]);
  useEffect(() => {
    if (!decision || (roleless && decision.kind !== 'allow')) return;
    if (decision.kind === 'redirect')
      window.location.href = cabinetUrl(
        decision.to,
        window.location.host,
        window.location.protocol,
      );
    else if (decision.kind === 'onboarding') router.replace('/onboarding');
    else if (decision.kind === 'denied') router.replace('/access-denied');
  }, [decision, router, roleless]);

  const value = useMemo<Session | null>(() => {
    if (!me.data || !ctx.data) return null;
    const c: StudioContext = {
      roles: me.data.roles,
      artistLabels: ctx.data.artist?.labels ?? [],
      labelRole: ctx.data.label?.role ?? null,
    };
    return {
      user: me.data,
      ctx: ctx.data,
      mode,
      can: (a, scope) => canDo(mode, c, a, scope),
      permCtx: c,
      hasBothCabinets: me.data.roles.includes('artist') && me.data.roles.includes('label_member'),
      limited: decision?.kind !== 'allow',
    };
  }, [me.data, ctx.data, mode, decision?.kind]);

  if (!value || !allowed) return <FullPageLoader />;
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}
