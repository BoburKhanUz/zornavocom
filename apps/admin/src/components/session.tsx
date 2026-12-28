'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import type { AdminMe, AdminPermission } from '@zornavo/shared';
import { ApiRequestError, ErrorState, Skeleton, ZornavoMark } from '@zornavo/panel-ui';
import { getApi } from '@/lib/api';
import { hasPermission } from '@/lib/permissions';
import { useT } from '@/lib/i18n';
import { setObservabilityUser } from '@/lib/observability';

interface Impersonation {
  id: string;
  name: string;
}
interface SessionValue {
  me: AdminMe;
  can: (p: AdminPermission) => boolean;
  impersonation: Impersonation | null;
  startImpersonation: (i: Impersonation) => void;
  stopImpersonation: () => void;
  logout: () => Promise<void>;
}
const Ctx = createContext<SessionValue | null>(null);
const IMP_KEY = 'zn.admin.impersonate';

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside SessionGate');
  return v;
}

function Loader() {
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

export function SessionGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const api = getApi();
  const q = useQuery({
    queryKey: ['admin-me'],
    queryFn: () => api.me(),
    retry: false,
    staleTime: 60_000,
  });
  // Faqat sessiya haqiqatan tugagan bo'lsa kirish sahifasi; tarmoq/server uzilishida — «Qayta urinish».
  const signedOut =
    q.error instanceof ApiRequestError && (q.error.status === 401 || q.error.status === 403);
  const [impersonation, setImp] = useState<Impersonation | null>(null);
  useEffect(() => {
    const raw = sessionStorage.getItem(IMP_KEY);
    if (raw) setImp(JSON.parse(raw) as Impersonation);
  }, []);
  useEffect(() => {
    if (signedOut) router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
  }, [signedOut, router]);
  // Xatolarni kuzatish: faqat ichki xodim id.
  const userId = q.data?.id;
  useEffect(() => setObservabilityUser(userId ?? null), [userId]);
  const logout = useCallback(async () => {
    setObservabilityUser(null);
    sessionStorage.removeItem(IMP_KEY);
    await api.logout().catch(() => undefined);
    window.location.href = '/login';
  }, [api]);
  const value = useMemo<SessionValue | null>(
    () =>
      q.data
        ? {
            me: q.data,
            can: (p) => hasPermission(q.data, p),
            impersonation,
            startImpersonation: (i) => {
              sessionStorage.setItem(IMP_KEY, JSON.stringify(i));
              setImp(i);
            },
            stopImpersonation: () => {
              sessionStorage.removeItem(IMP_KEY);
              setImp(null);
            },
            logout,
          }
        : null,
    [q.data, impersonation, logout],
  );
  if (!value && q.isError && !signedOut)
    return (
      <div className="flex min-h-dvh items-center justify-center p-4">
        <ErrorState onRetry={() => void q.refetch()} />
      </div>
    );
  if (!value) return <Loader />;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
