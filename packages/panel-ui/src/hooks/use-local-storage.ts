'use client';
import { useCallback, useEffect, useState } from 'react';

/** localStorage bilan sinxron holat (faqat maxfiy bo'lmagan UI sozlamalari uchun — hech qachon token emas). */
export function useLocalStorage<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) setValue(JSON.parse(raw) as T);
    } catch {
      /* e'tiborsiz */
    }
  }, [key]);
  const set = useCallback(
    (v: T | ((p: T) => T)) => {
      setValue((prev) => {
        const next = typeof v === 'function' ? (v as (p: T) => T)(prev) : v;
        try {
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* e'tiborsiz */
        }
        return next;
      });
    },
    [key],
  );
  return [value, set];
}
