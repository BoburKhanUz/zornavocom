'use client';

import { usePathname } from 'next/navigation';
import { useState } from 'react';

let firstPath: string | null = null;
let moved = false;

/**
 * Komponent birinchi yuklangan sahifada emas, ilova ichidagi o'tishda paydo bo'lganmi. Server va gidratsiyada doim
 * `false` — kirish animatsiyasi faqat o'tishlarda ishlaydi va birinchi ko'rinishni (LCP) kechiktirmaydi.
 */
export function useClientNavigation(): boolean {
  const path = usePathname();
  return useState(() => {
    if (typeof window === 'undefined') return false;
    firstPath ??= path;
    if (path !== firstPath) moved = true;
    return moved;
  })[0];
}
