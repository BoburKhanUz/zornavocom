'use client';
import { useEffect, useRef } from 'react';

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) ||
    el.getAttribute('role') === 'combobox'
  );
}

/** Oddiy klaviatura yorliqlari. Kalit: 'a', 'shift+?', 'mod+k' (mod = Ctrl yoki Cmd). Matn kiritishda ishlamaydi (mod bundan mustasno). */
export function useHotkeys(map: Record<string, (e: KeyboardEvent) => void>, enabled = true) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    if (!enabled) return;
    const handler = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const combo = `${mod ? 'mod+' : ''}${e.shiftKey && key.length === 1 && !/[a-z0-9]/.test(key) ? '' : e.shiftKey ? 'shift+' : ''}${key}`;
      const fn = ref.current[combo];
      if (!fn) return;
      if (!mod && isTyping(e.target)) return;
      if (
        document.querySelector('[role="dialog"][data-state="open"]') &&
        !mod &&
        !combo.startsWith('escape')
      ) {
        // Dialog ochiq bo'lsa sahifa yorliqlari ishlamaydi
        const dlg = document.querySelector('[role="dialog"][data-state="open"]');
        if (dlg && !dlg.contains(e.target as Node)) return;
        if (dlg) return;
      }
      e.preventDefault();
      fn(e);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [enabled]);
}
