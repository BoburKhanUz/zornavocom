'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { Heart } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';

interface HeartButtonProps {
  liked: boolean;
  onToggle(): void;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  /** ro'yxatda faqat hoverda ko'rinadi (yoqilgan bo'lsa doim) */
  subtle?: boolean;
}

/** "Sevimlilar" tugmasi: bosilganda yurak "portlaydi". */
export function HeartButton({ liked, onToggle, size = 'md', className, subtle }: HeartButtonProps) {
  const t = useTranslations('menu');
  const dims = { sm: 'size-9', md: 'size-11', lg: 'size-12' }[size];
  const icon = { sm: 'size-[18px]', md: 'size-5', lg: 'size-6' }[size];
  return (
    <button
      type="button"
      aria-label={liked ? t('unlike') : t('like')}
      aria-pressed={liked}
      title={liked ? t('unlike') : t('like')}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onToggle();
      }}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full transition-[color,opacity] hover:bg-white/8',
        liked ? 'text-like' : 'text-fg-2 hover:text-fg',
        subtle &&
          !liked &&
          'opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100',
        dims,
        className,
      )}
    >
      <m.span
        key={liked ? 'on' : 'off'}
        initial={liked ? { scale: 0.5 } : false}
        animate={{ scale: [null, 1.25, 1] }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className="inline-flex"
      >
        <Heart className={cn(icon, liked && 'fill-current')} aria-hidden />
      </m.span>
      <AnimatePresence>
        {liked && (
          <m.span
            key="burst"
            aria-hidden
            className="pointer-events-none absolute inset-1 rounded-full border-2 border-like"
            initial={{ scale: 0.4, opacity: 0.9 }}
            animate={{ scale: 1.4, opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>
    </button>
  );
}
