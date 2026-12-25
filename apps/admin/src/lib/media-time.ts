/** "m:ss" yoki butun soniyalar → millisekund (noto'g'ri bo'lsa null). */
export function parseClock(v: string): number | null {
  const s = v.trim();
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(s);
  if (m) return (Number(m[1]) * 60 + Number(m[2])) * 1000;
  return /^\d{1,4}$/.test(s) ? Number(s) * 1000 : null;
}

/** Millisekund → "m:ss". */
export const clock = (ms: number): string =>
  `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
