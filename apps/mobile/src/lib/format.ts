/** 222 → "3:42" */
export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** 2450000 → "2,4 mln" (locale'ga mos qisqa yozuv). */
export function formatCount(n: number, locale: string): string {
  const tag = locale === 'uz-Cyrl' ? 'uz-Cyrl' : locale === 'uz-Latn' ? 'uz' : locale;
  try {
    return new Intl.NumberFormat(tag, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  } catch {
    return String(n);
  }
}

export function joinArtists(artists: readonly { name: string }[]): string {
  return artists.map((a) => a.name).join(', ');
}
