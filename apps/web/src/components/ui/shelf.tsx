'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';
import { IconButton } from './icon-button';

export function SectionHeader({
  title,
  href,
  id,
  actions,
}: {
  title: string;
  href?: string;
  id?: string;
  actions?: ReactNode;
}) {
  const t = useTranslations('common');
  return (
    <div className="mb-3 flex items-end justify-between gap-4 px-1">
      <h2
        id={id}
        className="line-clamp-2 min-w-0 text-xl font-bold tracking-tight [overflow-wrap:anywhere] md:text-2xl"
      >
        {href ? (
          <Link href={href} className="hover:underline">
            {title}
          </Link>
        ) : (
          title
        )}
      </h2>
      <div className="flex shrink-0 items-center gap-1">
        {actions}
        {href && (
          <Link
            href={href}
            className="rounded-full px-2 py-1 text-xs font-bold uppercase tracking-wider text-fg-2 hover:text-fg"
          >
            {t('seeAll')}
          </Link>
        )}
      </div>
    </div>
  );
}

/** Gorizontal javon: sichqoncha bilan strelkalar, teginishda surish, scroll-snap. */
export function Shelf({
  title,
  href,
  children,
  className,
}: {
  title: string;
  href?: string;
  children: ReactNode;
  className?: string;
}) {
  const t = useTranslations('common');
  const ta = useTranslations('a11y');
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const id = `shelf-${title.replace(/\W+/g, '-').toLowerCase()}`;

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdges({
      start: el.scrollLeft < 8,
      end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8,
    });
  }, []);

  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [update, children]);

  const scroll = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };

  return (
    <section aria-labelledby={id} className={cn('relative', className)}>
      <SectionHeader
        title={title}
        href={href}
        id={id}
        actions={
          <div className="hidden gap-1 md:flex">
            <IconButton
              label={ta('shelfPrev', { title })}
              size="sm"
              disabled={edges.start}
              onClick={() => scroll(-1)}
            >
              <ChevronLeft className="size-5" aria-hidden />
            </IconButton>
            <IconButton
              label={ta('shelfNext', { title })}
              tooltipAlign="end"
              size="sm"
              disabled={edges.end}
              onClick={() => scroll(1)}
            >
              <ChevronRight className="size-5" aria-hidden />
            </IconButton>
          </div>
        }
      />
      <div
        ref={ref}
        onScroll={update}
        role="list"
        aria-label={title}
        className="no-scrollbar -mx-1 grid snap-x snap-mandatory scroll-px-1 auto-cols-[46%] grid-flow-col overflow-x-auto overscroll-x-contain sm:auto-cols-[31%] md:auto-cols-[23%] lg:auto-cols-[19%] xl:auto-cols-[16%] 2xl:auto-cols-[13.5%]"
        data-more={t('more')}
      >
        {children}
      </div>
    </section>
  );
}
