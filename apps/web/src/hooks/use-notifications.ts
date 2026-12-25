'use client';

import type { NotificationPreferenceItem, NotificationView } from '@zornavo/shared';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { api } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';

/** O'qilmaganlar soni: har 60 soniyada (faqat ochiq vkladkada) va oynaga qaytganda yangilanadi. */
export const UNREAD_POLL_MS = 60_000;
const PAGE_SIZE = 20;

type Page = { items: NotificationView[]; nextCursor: string | null };

export function useUnreadCount() {
  const authed = useAuth((s) => s.status === 'authenticated');
  return useQuery({
    queryKey: qk.unreadCount,
    queryFn: () => api.notifications.unreadCount(),
    enabled: authed,
    refetchInterval: UNREAD_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
  });
}

export function useNotificationsList(filter: 'all' | 'unread') {
  const authed = useAuth((s) => s.status === 'authenticated');
  return useInfiniteQuery({
    queryKey: qk.notifications(filter),
    queryFn: ({ pageParam }) =>
      api.notifications.list({
        cursor: pageParam,
        limit: PAGE_SIZE,
        unreadOnly: filter === 'unread',
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last: Page) => last.nextCursor,
    enabled: authed,
    refetchOnWindowFocus: true,
  });
}

/** Keshdagi barcha sahifalarda bitta elementni yangilash/olib tashlash (optimistik). */
function patchLists(
  qc: ReturnType<typeof useQueryClient>,
  fn: (n: NotificationView) => NotificationView | null,
) {
  for (const filter of ['all', 'unread'] as const) {
    qc.setQueryData<InfiniteData<Page, string | null>>(qk.notifications(filter), (data) =>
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
  const t = useTranslations('inbox');
  const onError = () => {
    toast({ message: t('error'), tone: 'error' });
    void qc.invalidateQueries({ queryKey: qk.notificationsAll });
  };
  const setUnread = (unread: number) => qc.setQueryData(qk.unreadCount, unread);
  const now = () => new Date().toISOString();

  const markRead = useMutation({
    mutationFn: (ids: string[]) => api.notifications.markRead(ids),
    onMutate: (ids) =>
      patchLists(qc, (n) =>
        ids.includes(n.id) ? { ...n, read: true, readAt: n.readAt ?? now() } : n,
      ),
    onSuccess: (r) => setUnread(r.unread),
    onError,
  });
  const markAllRead = useMutation({
    mutationFn: () => api.notifications.markAllRead(),
    onMutate: () => patchLists(qc, (n) => ({ ...n, read: true, readAt: n.readAt ?? now() })),
    onSuccess: (r) => {
      setUnread(r.unread);
      void qc.invalidateQueries({ queryKey: qk.notifications('unread') });
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (n: NotificationView) => api.notifications.remove(n.id),
    onMutate: (target) => {
      patchLists(qc, (n) => (n.id === target.id ? null : n));
      if (!target.read) qc.setQueryData<number>(qk.unreadCount, (c) => Math.max(0, (c ?? 1) - 1));
    },
    onSuccess: () => toast({ message: t('deleted') }),
    onError,
  });
  return { markRead, markAllRead, remove };
}

export function useNotificationPreferences() {
  const authed = useAuth((s) => s.status === 'authenticated');
  return useQuery({
    queryKey: qk.notificationPrefs,
    queryFn: () => api.notifications.preferences(),
    enabled: authed,
  });
}

export function useUpdateNotificationPreference() {
  const qc = useQueryClient();
  const t = useTranslations('inbox');
  return useMutation({
    mutationFn: (item: NotificationPreferenceItem) => api.notifications.updatePreferences([item]),
    onMutate: async (item) => {
      await qc.cancelQueries({ queryKey: qk.notificationPrefs });
      const prev = qc.getQueryData<NotificationPreferenceItem[]>(qk.notificationPrefs);
      qc.setQueryData<NotificationPreferenceItem[]>(qk.notificationPrefs, (items) =>
        items?.map((p) =>
          p.type === item.type && p.channel === item.channel ? { ...p, enabled: item.enabled } : p,
        ),
      );
      return { prev };
    },
    onSuccess: (items) => {
      qc.setQueryData(qk.notificationPrefs, items);
      toast({ message: t('prefs.saved') });
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.notificationPrefs, ctx.prev);
      toast({ message: t('error'), tone: 'error' });
    },
  });
}
