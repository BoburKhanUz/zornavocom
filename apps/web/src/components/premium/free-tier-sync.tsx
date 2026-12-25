'use client';

import { skipLimitDetailsSchema } from '@zornavo/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useIsAuthed } from '@/hooks/use-library';
import { api } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { useFreeTier } from '@/stores/free-tier';
import { setSkipLimitHandler } from '@/stores/player-instance';

/**
 * Ko'rinmas: `GET /player/entitlements` dan bepul tarif holati (`shuffleOnly`, `trialEndsAt`) pleyer va UI uchun
 * global store'ga; server skip limiti (`429 SKIP_LIMIT_REACHED`) — yagona upsell oynasi (teskari sanoq bilan).
 */
export function FreeTierSync() {
  const authed = useIsAuthed();
  const setEntitlements = useFreeTier((s) => s.setEntitlements);
  const { data } = useQuery({
    queryKey: qk.entitlements,
    queryFn: () => api.entitlements(),
    enabled: authed,
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    if (!authed) setEntitlements({ shuffleOnly: false, trialEndsAt: null });
    else if (data)
      setEntitlements({
        shuffleOnly: data.shuffleOnly ?? false,
        trialEndsAt: data.trialEndsAt ?? null,
        skipLimitPerHour: data.premium ? null : data.skipLimitPerHour,
      });
  }, [authed, data, setEntitlements]);

  useEffect(() => {
    setSkipLimitHandler((details) => {
      const d = skipLimitDetailsSchema.safeParse(details ?? {});
      const sec = d.success ? d.data.retryAfterSec : 3600;
      useFreeTier
        .getState()
        .openUpsell({
          reason: 'skip',
          retryAt: Date.now() + sec * 1000,
          limit: d.success ? (d.data.limit ?? null) : null,
        });
    });
  }, []);

  return null;
}
