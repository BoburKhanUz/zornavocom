'use client';

import { useEffect } from 'react';
import { useUi } from '@/stores/ui';

/** Sahifa nomi va rangi yopishqoq sarlavhada (aylantirilganda) ko'rinadi. */
export function usePageChrome(title: string | null | undefined, color?: string | null) {
  const setChrome = useUi((s) => s.setChrome);
  useEffect(() => {
    setChrome({ title: title ?? null, color: color ?? null });
    return () => setChrome({ title: null, color: null });
  }, [title, color, setChrome]);
}
