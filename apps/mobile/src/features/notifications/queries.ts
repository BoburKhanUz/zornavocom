import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import type { ClientNotification, NotificationPreferenceItem } from '@zornavo/shared';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useTranslation } from 'react-i18next';
import { api } from '@/api';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';

export const NOTIF_KEYS = {
  all: ['notifications'] as const,
  list: (filter: 'all' | 'unread') => ['notifications', 'list', filter] as const,
  unread: ['notifications', 'unread'] as const,
  prefs: ['notifications', 'prefs'] as const,
};
export const UNREAD_POLL_MS = 60_000;
type Page = { items: ClientNotification[]; nextCursor: string | null };

/** O'qilmaganlar soni: 60 soniyada bir va ilova oldingi planga qaytganda yangilanadi. */
export function useUnreadCount() {
  const authed = useAuth((s) => s.status === 'authed');
  const q = useQuery({
    queryKey: NOTIF_KEYS.unread,
    queryFn: api.notifications.unreadCount,
    enabled: authed,
    refetchInterval: UNREAD_POLL_MS,
    staleTime: 15_000,
  });
  const { refetch } = q;
  useEffect(() => {
    if (!authed) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refetch();
    });
    return () => sub.remove();
  }, [authed, refetch]);
  return q;
}

export function useNotificationsList(filter: 'all' | 'unread') {
  const authed = useAuth((s) => s.status === 'authed');
  return useInfiniteQuery({
    queryKey: NOTIF_KEYS.list(filter),
    queryFn: ({ pageParam }) =>
      api.notifications.list({ cursor: pageParam, unreadOnly: filter === 'unread', limit: 20 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last: Page) => last.nextCursor,
    enabled: authed,
  });
}

/** Keshdagi sahifalarda elementni optimistik yangilash (null — olib tashlash). */
export function patchNotificationLists(
  qc: QueryClient,
  fn: (n: ClientNotification) => ClientNotification | null,
) {
  for (const filter of ['all', 'unread'] as const) {
    qc.setQueryData<InfiniteData<Page, string | null>>(NOTIF_KEYS.list(filter), (data) =>
      data
        ? {
            ...data,
            pages: data.pages.map((p) => ({
              ...p,
              items: p.items.flatMap((n) => {
                const r = fn(n);
                return r ? [r] : [];
              }),
            })),
          }
        : data,
    );
  }
}

export function useNotificationActions() {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const onError = () => {
    toast({ message: t('inbox.error'), tone: 'error' });
    void qc.invalidateQueries({ queryKey: NOTIF_KEYS.all });
  };
  const now = () => new Date().toISOString();
  const markRead = useMutation({
    mutationFn: (ids: string[]) => api.notifications.markRead(ids),
    onMutate: (ids) =>
      patchNotificationLists(qc, (n) =>
        ids.includes(n.id) ? { ...n, read: true, readAt: n.readAt ?? now() } : n,
      ),
    onSuccess: (r) => qc.setQueryData(NOTIF_KEYS.unread, r.unread),
    onError,
  });
  const markAllRead = useMutation({
    mutationFn: () => api.notifications.markRead(),
    onMutate: () =>
      patchNotificationLists(qc, (n) => ({ ...n, read: true, readAt: n.readAt ?? now() })),
    onSuccess: (r) => {
      qc.setQueryData(NOTIF_KEYS.unread, r.unread);
      void qc.invalidateQueries({ queryKey: NOTIF_KEYS.list('unread') });
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (n: ClientNotification) => api.notifications.remove(n.id),
    onMutate: (target) => {
      patchNotificationLists(qc, (n) => (n.id === target.id ? null : n));
      if (!target.read && !target.readAt)
        qc.setQueryData<number>(NOTIF_KEYS.unread, (c) => Math.max(0, (c ?? 1) - 1));
    },
    onSuccess: () => toast({ message: t('inbox.deleted'), tone: 'success' }),
    onError,
  });
  return { markRead, markAllRead, remove };
}

export function useNotificationPreferences() {
  const authed = useAuth((s) => s.status === 'authed');
  return useQuery({
    queryKey: NOTIF_KEYS.prefs,
    queryFn: api.notifications.preferences,
    enabled: authed,
  });
}

export function useUpdateNotificationPreference() {
  const qc = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: (item: NotificationPreferenceItem) => api.notifications.updatePreferences([item]),
    onMutate: async (item) => {
      await qc.cancelQueries({ queryKey: NOTIF_KEYS.prefs });
      const prev = qc.getQueryData<NotificationPreferenceItem[]>(NOTIF_KEYS.prefs);
      qc.setQueryData<NotificationPreferenceItem[]>(NOTIF_KEYS.prefs, (items) =>
        items?.map((p) =>
          p.type === item.type && p.channel === item.channel ? { ...p, enabled: item.enabled } : p,
        ),
      );
      return { prev };
    },
    onSuccess: (items) => qc.setQueryData(NOTIF_KEYS.prefs, items),
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(NOTIF_KEYS.prefs, ctx.prev);
      toast({ message: t('inbox.error'), tone: 'error' });
    },
  });
}
