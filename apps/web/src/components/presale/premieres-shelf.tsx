'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Shelf } from '@/components/ui/shelf';
import { CoverImage } from '@/components/ui/cover-image';
import { Countdown } from './countdown';
import { presaleApi, presaleKeys } from './presale-api';
import { useUzs } from './purchase-sheet';

/** Bosh sahifa "Premyeralar": sotuvdagi va yaqinlashayotgan erta tinglash relizlari (bo'sh bo'lsa — ko'rinmaydi). */
export function PremieresShelf() {
  const t = useTranslations('presale');
  const uzs = useUzs();
  const q = useQuery({
    queryKey: presaleKeys.premieres,
    queryFn: () => presaleApi().premieres(),
    staleTime: 60_000,
  });
  if (!q.data?.length) return null;
  return (
    <Shelf title={t('premieres.title')}>
      {q.data.map((p) => (
        <Link
          key={p.id}
          role="listitem"
          href={`/presale/${p.id}`}
          className="group block min-w-0 snap-start rounded-xl p-2 transition-colors hover:bg-white/[0.06] sm:p-3"
          data-testid="premiere-card"
        >
          <div className="relative">
            <CoverImage src={p.coverUrl} alt="" rounded="lg" className="aspect-square w-full" />
            <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-bold text-accent backdrop-blur">
              {p.status === 'live' ? t('premieres.live') : t('premieres.soon')}
            </span>
          </div>
          <p className="mt-2 truncate font-semibold">{p.title}</p>
          <p className="truncate text-sm text-fg-2">{p.artistName}</p>
          <p className="mt-1 text-xs font-semibold text-accent">
            {t('premieres.from', { amount: uzs(p.priceUzs) })}
          </p>
          <Countdown target={p.premiereAt} compact className="mt-1 block text-xs text-fg-3" />
        </Link>
      ))}
    </Shelf>
  );
}
