'use client';

import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils/cn';

/**
 * Markaziy tugma atrofidagi oltin halqalar: ijroda sekin "nafas oladi" va tarqaladi. `prefers-reduced-motion`
 * yoqilgan bo'lsa — statik halqalar (animatsiyasiz).
 */
export function OqimRings({ active, className }: { active: boolean; className?: string }) {
  const reduce = useReducedMotion();
  const rings = [0, 1, 2];
  return (
    <span aria-hidden className={cn('pointer-events-none absolute inset-0', className)}>
      {rings.map((i) =>
        reduce || !active ? (
          <span
            key={i}
            className="absolute inset-0 rounded-full border border-accent/25"
            style={{ transform: `scale(${1.18 + i * 0.2})`, opacity: active ? 0.7 - i * 0.2 : 0.45 - i * 0.12 }}
          />
        ) : (
          <motion.span
            key={i}
            className="absolute inset-0 rounded-full border border-accent/40"
            initial={{ scale: 1, opacity: 0.6 }}
            animate={{ scale: [1, 1.75], opacity: [0.55, 0] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeOut', delay: i * 0.93 }}
          />
        ),
      )}
    </span>
  );
}
