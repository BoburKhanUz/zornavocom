'use client';

import { AnimatePresence, motion } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils/cn';

/** Pauza ↔ ijro ikonkasi (silliq almashadi). */
export function PlayPauseIcon({ playing, className }: { playing: boolean; className?: string }) {
  return (
    <span
      className={cn('relative inline-flex size-5 items-center justify-center', className)}
      aria-hidden
    >
      <AnimatePresence initial={false} mode="popLayout">
        {playing ? (
          <motion.svg
            key="pause"
            viewBox="0 0 24 24"
            className="absolute size-full"
            initial={{ scale: 0.4, opacity: 0, rotate: -45 }}
            animate={{ scale: 1, opacity: 1, rotate: 0 }}
            exit={{ scale: 0.4, opacity: 0, rotate: 45 }}
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          >
            <rect x="6" y="4.5" width="4" height="15" rx="1.3" fill="currentColor" />
            <rect x="14" y="4.5" width="4" height="15" rx="1.3" fill="currentColor" />
          </motion.svg>
        ) : (
          <motion.svg
            key="play"
            viewBox="0 0 24 24"
            className="absolute size-full"
            initial={{ scale: 0.4, opacity: 0, rotate: 45 }}
            animate={{ scale: 1, opacity: 1, rotate: 0 }}
            exit={{ scale: 0.4, opacity: 0, rotate: -45 }}
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          >
            <path
              d="M8 5.6v12.8a1.2 1.2 0 0 0 1.8 1l10-6.4a1.2 1.2 0 0 0 0-2L9.8 4.6A1.2 1.2 0 0 0 8 5.6Z"
              fill="currentColor"
            />
          </motion.svg>
        )}
      </AnimatePresence>
    </span>
  );
}

interface PlayButtonProps {
  playing: boolean;
  loading?: boolean;
  onClick(): void;
  label: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'accent' | 'white';
  className?: string;
}

export function PlayButton({
  playing,
  loading,
  onClick,
  label,
  size = 'md',
  variant = 'accent',
  className,
}: PlayButtonProps) {
  const dims = { sm: 'size-9', md: 'size-12', lg: 'size-14', xl: 'size-16' }[size];
  const icon = { sm: 'size-4', md: 'size-5', lg: 'size-6', xl: 'size-7' }[size];
  return (
    <motion.button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onClick();
      }}
      whileHover={{ scale: 1.06 }}
      whileTap={{ scale: 0.92 }}
      transition={{ type: 'spring', stiffness: 500, damping: 25 }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full shadow-lg',
        variant === 'accent'
          ? 'bg-accent text-on-accent shadow-[0_8px_24px_-6px_rgb(250_204_21/0.55)] hover:bg-accent-hover'
          : 'bg-white text-bg',
        dims,
        className,
      )}
    >
      {loading ? (
        <Loader2 className={cn(icon, 'animate-spin')} aria-hidden />
      ) : (
        <PlayPauseIcon playing={playing} className={cn(icon, !playing && 'translate-x-[1px]')} />
      )}
    </motion.button>
  );
}
