import type { StatsGranularity, StatsPoint } from '@zornavo/shared';

/** Kunlik nuqtalarni hafta yoki oy bo'yicha yig'ish (followers — oxirgi qiymat). */
export function aggregate(series: StatsPoint[], g: StatsGranularity): StatsPoint[] {
  if (g === 'day') return series;
  const buckets = new Map<string, StatsPoint>();
  for (const p of series) {
    const d = new Date(`${p.date}T00:00:00Z`);
    let key: string;
    if (g === 'month') key = `${p.date.slice(0, 7)}-01`;
    else {
      const day = (d.getUTCDay() + 6) % 7;
      key = new Date(d.getTime() - day * 86400000).toISOString().slice(0, 10);
    }
    const b = buckets.get(key);
    if (!b) buckets.set(key, { ...p, date: key });
    else {
      b.streams += p.streams;
      b.listeners += p.listeners;
      b.likes += p.likes;
      b.followers = p.followers;
    }
  }
  return [...buckets.values()];
}
