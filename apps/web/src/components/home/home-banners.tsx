'use client';

import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { CoverImage } from '@/components/ui/cover-image';
import type { HomeBanner } from '@/lib/api/schemas';
import { cn } from '@/lib/utils/cn';

/**
 * Admin bannerlari. Telefonda — ixcham qator (kichik rasm + matn), kengroq ekranda — keng rasmli kartalar.
 * Bitta bo'lsa butun kenglikni oladi, ko'p bo'lsa yon tomonga suriladi.
 */
export function HomeBanners({ banners }: { banners: HomeBanner[] }) {
  const t = useTranslations('home');
  const items = banners.filter((b) => b.target);
  if (!items.length) return null;
  const single = items.length === 1;
  return (
    <section aria-label={t('banners')}>
      <ul
        className={cn(
          'no-scrollbar grid snap-x snap-mandatory grid-flow-col gap-3 overflow-x-auto overscroll-x-contain md:gap-4',
          single
            ? 'auto-cols-[100%]'
            : 'auto-cols-[88%] md:auto-cols-[calc(50%-8px)] xl:auto-cols-[calc((100%-32px)/3)]',
        )}
      >
        {items.map((b) => (
          <li key={b.id} className="min-w-0 snap-start">
            <Link
              href={`/${b.target!.type}/${b.target!.id}`}
              className="group relative isolate flex h-full items-center gap-3.5 overflow-hidden rounded-2xl border border-white/[0.07] bg-surface p-3 -outline-offset-2 transition-colors hover:bg-white/[0.08] md:h-48 md:items-end md:rounded-[20px] md:p-5"
            >
              <CoverImage
                src={b.imageUrl}
                alt=""
                rounded="md"
                sizes="(min-width: 768px) 640px, 64px"
                className="size-16 shrink-0 md:absolute md:inset-0 md:-z-10 md:aspect-auto md:size-full md:rounded-none"
              />
              <span
                aria-hidden
                className="absolute inset-0 -z-10 hidden bg-gradient-to-r from-black/85 via-black/55 to-black/10 md:block"
              />
              <span className="min-w-0 flex-1 md:max-w-[70%] md:flex-none">
                <span className="block text-[11px] font-extrabold uppercase tracking-[0.12em] text-accent">
                  {t(`bannerKind.${b.target!.type}`)}
                </span>
                <span className="mt-0.5 line-clamp-2 text-base font-extrabold leading-tight [overflow-wrap:anywhere] md:mt-1 md:text-2xl md:font-black">
                  {b.title}
                </span>
                {b.subtitle && b.subtitle !== b.title && (
                  <span className="mt-0.5 line-clamp-1 text-[13px] text-fg-2 md:mt-1">
                    {b.subtitle}
                  </span>
                )}
              </span>
              <ChevronRight className="size-5 shrink-0 text-fg-2 md:hidden" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
