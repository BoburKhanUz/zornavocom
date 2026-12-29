'use client';

import * as m from 'motion/react-m';
import type { ReactNode } from 'react';
import { useClientNavigation } from '@/hooks/use-client-navigation';

/**
 * Sahifalar almashganda yumshoq paydo bo'lish (prefers-reduced-motion hurmat qilinadi). Birinchi ochilishda
 * animatsiya yo'q: aks holda serverdan tayyor kelgan sahifa JavaScript yuklanguncha ko'rinmas (`opacity: 0`) turardi.
 */
export default function Template({ children }: { children: ReactNode }) {
  const animate = useClientNavigation();
  return (
    <m.div
      className="relative isolate"
      initial={animate ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </m.div>
  );
}
