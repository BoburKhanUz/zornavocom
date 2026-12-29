'use client';

import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { CoverImage } from '@/components/ui/cover-image';
import { useClientNavigation } from '@/hooks/use-client-navigation';
import { cn } from '@/lib/utils/cn';

interface DetailHeroProps {
  color: string;
  coverUrl: string | null;
  title: string;
  label: ReactNode;
  meta: ReactNode;
  round?: boolean;
  description?: ReactNode;
}

/** Albom/artist/pleylist/trek sahifasi boshi: fon muqova rangidan olinadi. */
export function DetailHero({
  color,
  coverUrl,
  title,
  label,
  meta,
  round,
  description,
}: DetailHeroProps) {
  const long = title.length > 28;
  const animate = useClientNavigation();
  return (
    // Fon qatlami sahifa stacking-kontekstida (template.tsx: `isolate`) eng pastda turadi va
    // hero'dan pastga cho'zilsa ham keyingi kontentni (ActionBar, ro'yxat) yopib qo'ymaydi.
    <div className="relative">
      <div
        aria-hidden
        className="absolute inset-x-0 -top-[var(--header-h)] -z-10 h-[calc(100%+var(--header-h)+240px)] transition-[background] duration-700"
        style={{
          background: `linear-gradient(180deg, ${color} 0%, color-mix(in srgb, ${color} 45%, #09090b) 55%, #09090b 100%)`,
        }}
      />
      <div className="flex flex-col items-center gap-5 px-4 pb-6 pt-4 text-center sm:flex-row sm:items-end sm:gap-7 sm:text-left md:px-6 md:pt-8 lg:px-8">
        <motion.div
          initial={animate ? { opacity: 0, scale: 0.94 } : false}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: 'spring', stiffness: 200, damping: 22 }}
          className="shrink-0"
        >
          <CoverImage
            src={coverUrl}
            alt={title}
            priority
            sizes="(min-width: 1280px) 240px, (min-width: 768px) 224px, 192px"
            rounded={round ? 'full' : 'lg'}
            kind={round ? 'artist' : 'cover'}
            className="size-44 shadow-[0_24px_60px_-12px_rgb(0_0_0/0.7)] sm:size-48 md:size-56 xl:size-60"
          />
        </motion.div>
        <div className="min-w-0 max-w-full flex-1 pb-1">
          <div className="text-xs font-bold uppercase tracking-[0.14em] text-white/80 sm:text-[13px]">
            {label}
          </div>
          <h1
            className={cn(
              'mt-2 font-black tracking-tight text-white [overflow-wrap:anywhere] [text-wrap:balance]',
              long
                ? 'text-3xl leading-tight sm:text-4xl lg:text-5xl'
                : 'text-4xl leading-[1.05] sm:text-5xl lg:text-6xl xl:text-7xl',
            )}
          >
            {title}
          </h1>
          {description && (
            <div className="mt-3 line-clamp-2 text-sm text-white/75">{description}</div>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-sm text-white/85 sm:justify-start">
            {meta}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Tor ekranda (390px) tugmalar ko'p bo'lsa keyingi qatorga o'tadi — sahifa gorizontal surilmasin. */
export function ActionBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-2 gap-y-2 px-4 py-4 sm:gap-x-3 md:gap-x-4 md:px-6 lg:px-8',
        className,
      )}
    >
      {children}
    </div>
  );
}

export const Dot = () => (
  <span aria-hidden className="text-white/60">
    •
  </span>
);
