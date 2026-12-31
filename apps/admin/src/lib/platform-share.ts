/** "20", "12,5" → bps (2000, 1250). Noto'g'ri yoki 0..100 dan tashqari qiymat — null. */
export function parseSharePercent(raw: string): number | null {
  const s = raw.trim().replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
  const bps = Math.round(Number(s) * 100);
  return bps <= 10_000 ? bps : null;
}

/**
 * Ulush qaysi oylardan boshlanishi mumkin: keyingi 3 oy; kamayganda joriy oy ham. Oshirish — `earliestRaise` oyidan
 * (oldindan xabar muddati, API hisoblaydi va qayta tekshiradi).
 */
export function shareMonths(currentMonth: string, raise: boolean, earliestRaise: string): string[] {
  const [y, m] = (raise ? earliestRaise : currentMonth).split('-').map(Number) as [number, number];
  return (raise ? [0, 1, 2] : [1, 2, 3, 0]).map((add) =>
    new Date(Date.UTC(y, m - 1 + add, 1)).toISOString().slice(0, 7),
  );
}
