'use client';

import { useQuery } from '@tanstack/react-query';
import { HeartHandshake } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import { useAuth } from '@/stores/auth';
import { presaleApi, presaleKeys } from './presale-api';

/** "#N qo'llab-quvvatlovchi" — premyeradan oldin sotib olgan muxlis nishoni. */
export function SupporterBadge({ number, className }: { number: number; className?: string }) {
  const t = useTranslations('presale');
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-xs font-bold text-accent',
        className,
      )}
      data-testid="supporter-badge"
    >
      <HeartHandshake className="size-3.5" aria-hidden />
      {t('badge', { number })}
    </span>
  );
}

/** Trek sahifasida: joriy foydalanuvchi shu trek relizini erta sotib olgan bo'lsa. */
export function TrackSupporterBadge({ trackId }: { trackId: string }) {
  const authed = useAuth((s) => s.status === 'authenticated');
  const q = useQuery({
    queryKey: presaleKeys.myBadges({ trackId }),
    queryFn: () => presaleApi().myBadges({ trackId }),
    enabled: authed,
    staleTime: 5 * 60_000,
  });
  const b = q.data?.[0];
  return b ? <SupporterBadge number={b.supporterNumber} /> : null;
}

/** Foydalanuvchi profilida: qo'llab-quvvatlagan relizlar nishonlari. */
export function ProfileSupporterBadges({ userId }: { userId: string }) {
  const t = useTranslations('presale');
  const q = useQuery({
    queryKey: presaleKeys.userBadges(userId),
    queryFn: () => presaleApi().userBadges(userId),
    staleTime: 5 * 60_000,
  });
  if (!q.data?.length) return null;
  return (
    <section aria-label={t('badgesTitle')} className="mb-8">
      <h2 className="mb-3 text-lg font-bold">{t('badgesTitle')}</h2>
      <ul className="flex flex-wrap gap-2">
        {q.data.map((b) => (
          <li key={b.presaleId}>
            <Link
              href={`/album/${b.albumId}`}
              className="inline-flex items-center gap-2 rounded-full bg-white/[0.04] py-1 pl-1 pr-3 text-sm hover:bg-white/[0.08]"
            >
              <SupporterBadge number={b.supporterNumber} />
              <span className="font-semibold">{b.albumTitle}</span>
              <span className="text-fg-3">· {b.artistName}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
