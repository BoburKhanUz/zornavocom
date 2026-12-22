'use client';

import { motion } from 'motion/react';
import type { ReactNode } from 'react';

/** Sahifalar almashganda yumshoq paydo bo'lish (prefers-reduced-motion hurmat qilinadi). */
export default function Template({ children }: { children: ReactNode }) {
  return (
    <motion.div
      className="relative isolate"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}
