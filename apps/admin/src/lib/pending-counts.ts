'use client';
import { useQuery } from '@tanstack/react-query';
import { opsApi } from './api-ext/ops';
import type { SectionId } from './permissions';

/** Navbatlar soni (dashboard "Sizni kutmoqda" kartasi va menyu belgilari) — bitta manba: `GET /admin/dashboard` `pending`. */
export interface PendingCounts {
  moderation: number;
  approvals: number;
  tickets?: number;
  fraud?: number;
}

export const DASHBOARD_SUMMARY_KEY = ['dashboard-summary'] as const;

/** Dashboard xulosasi (bitta query kaliti — karta ham, menyu ham bir xil son ko'rsatadi). */
export function useDashboardSummary() {
  return useQuery({
    queryKey: DASHBOARD_SUMMARY_KEY,
    queryFn: () => opsApi().dashboard(),
    refetchInterval: 60_000,
  });
}

/** Menyu belgisi: faqat navbatli bo'limlar va faqat > 0 bo'lsa (yuklanmagan — belgisiz). */
export function navBadge(
  section: SectionId | string,
  pending: PendingCounts | undefined,
): number | undefined {
  if (!pending) return undefined;
  const n =
    section === 'moderation'
      ? pending.moderation
      : section === 'approvals'
        ? pending.approvals
        : undefined;
  return n && n > 0 ? n : undefined;
}
