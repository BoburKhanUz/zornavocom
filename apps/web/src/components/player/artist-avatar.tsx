'use client';

import type { ArtistSummary } from '@zornavo/shared';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useDominantColor } from '@/hooks/use-dominant-color';
import { safeUrl } from '@/lib/utils/safe-url';

/** Ism bosh harflari (ikki so'z — ikki harf). */
export function artistInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const pick = (w: string) => Array.from(w)[0] ?? '';
  return (
    parts.length > 1 ? pick(parts[0]!) + pick(parts[parts.length - 1]!) : pick(parts[0] ?? '')
  ).toUpperCase();
}

/**
 * To'liq pleyer: sarlavha yonidagi kichik dumaloq artist rasmi (bir nechta ijrochi — birinchisi). Rasm bo'lmasa
 * yoki yuklanmasa — muqova rangidagi doira va bosh harflar. Bosilganda artist sahifasi (pleyer yopiladi).
 */
export function ArtistAvatar({
  artists,
  coverUrl,
  onNavigate,
}: {
  artists: ArtistSummary[];
  coverUrl: string | null | undefined;
  onNavigate?(): void;
}) {
  const t = useTranslations('player');
  const artist = artists[0];
  const bg = useDominantColor(coverUrl, '#3f3f46');
  const [failed, setFailed] = useState(false);
  if (!artist) return null;
  const src = failed ? null : safeUrl(artist.avatarUrl);
  return (
    <Link
      href={`/artist/${artist.id}`}
      onClick={onNavigate}
      aria-label={t('artistAvatar', { name: artist.name })}
      title={artist.name}
      data-testid="player-artist-avatar"
      className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-full font-bold text-white ring-2 ring-white/25 transition hover:ring-accent/70 focus-visible:ring-accent"
      style={{ background: bg }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- CDN rasmi, kichik doira
        <img
          src={src}
          alt=""
          className="size-full object-cover"
          draggable={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <span aria-hidden className="text-sm">
          {artistInitials(artist.name)}
        </span>
      )}
    </Link>
  );
}
