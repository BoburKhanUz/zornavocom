'use client';

import { adsAllowed, type ServedAd } from '@zornavo/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import { CoverImage } from '@/components/ui/cover-image';
import { adsApi } from '@/lib/ads/ads-api';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { getAdController } from '@/stores/player-instance';

/** Banner ekranning kamida yarmida 1 soniya ko'rinsa — impression (IAB standarti). */
const VIEW_THRESHOLD = 0.5;
const VIEW_MS = 1000;

export function useAdsAllowed(): boolean {
  const authed = useAuth((s) => s.status === 'authenticated');
  const ent = useQuery({
    queryKey: ['player', 'entitlements'],
    queryFn: () => adsApi().entitlements(),
    enabled: authed,
    staleTime: 5 * 60_000,
  });
  return authed && adsAllowed(ent.data);
}

/**
 * Bepul foydalanuvchilar uchun banner (`GET /ads/next?placement=banner`). Premium, `ads_enabled=false`
 * (bepul ishga tushirish) yoki to'ldirilmagan bo'lsa — hech narsa ko'rsatilmaydi.
 */
export function AdBanner({ className }: { className?: string }) {
  const allowed = useAdsAllowed();
  const q = useQuery({
    queryKey: ['ads', 'banner'],
    queryFn: () => adsApi().next('banner'),
    enabled: allowed,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const ad = q.data?.ad;
  if (!allowed || !ad || !ad.mediaUrl) return null;
  return <BannerView ad={ad} className={className} />;
}

function BannerView({ ad, className }: { ad: ServedAd; className?: string }) {
  const t = useTranslations('ads');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry && entry.intersectionRatio >= VIEW_THRESHOLD) {
          timer ??= setTimeout(() => {
            void getAdController().trackView(ad, VIEW_MS);
            obs.disconnect();
          }, VIEW_MS);
        } else if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      },
      { threshold: [0, VIEW_THRESHOLD, 1] },
    );
    obs.observe(el);
    return () => {
      obs.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [ad]);

  return (
    <div
      ref={ref}
      data-testid="ad-banner"
      className={cn(
        'relative overflow-hidden rounded-2xl border border-white/[0.06] bg-surface',
        className,
      )}
    >
      <button
        type="button"
        onClick={() => void getAdController().click(ad)}
        className="flex w-full items-center gap-4 p-3 text-left md:p-4"
      >
        <CoverImage src={ad.mediaUrl} alt="" className="size-16 shrink-0 md:size-20" rounded="lg" />
        <span className="min-w-0 flex-1">
          <span className="mb-1 inline-block rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-fg-2">
            {t('sponsored')}
          </span>
          <span className="block truncate font-semibold">{ad.title}</span>
          {ad.body && <span className="line-clamp-2 text-sm text-fg-2">{ad.body}</span>}
        </span>
        {ad.clickUrl && (
          <span className="hidden shrink-0 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-on-accent sm:inline">
            {t('learnMore')}
          </span>
        )}
      </button>
    </div>
  );
}
