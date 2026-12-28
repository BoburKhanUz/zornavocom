'use client';

import type { AlbumSummary, ArtistSummary } from '@zornavo/shared';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { api } from '@/lib/api';
import type { Genre, PlaylistSummary } from '@/lib/api/schemas';
import { qk } from '@/lib/query-keys';
import { cn } from '@/lib/utils/cn';
import { yearOf } from '@/lib/utils/format';
import { MediaCard } from './media-card';

export function AlbumCard({
  album,
  priority,
  showYear = true,
}: {
  album: AlbumSummary;
  priority?: boolean;
  showYear?: boolean;
}) {
  const t = useTranslations('album.type');
  const subtitle = showYear
    ? `${yearOf(album.releaseDate)} • ${t(album.type)}`
    : album.artists.map((a) => a.name).join(', ');
  return (
    <MediaCard
      href={`/album/${album.id}`}
      title={album.title}
      subtitle={subtitle}
      coverUrl={album.coverUrl}
      contextId={album.id}
      source="album"
      queryKey={qk.album(album.id)}
      loadTracks={async () => (await api.album(album.id)).tracks}
      priority={priority}
    />
  );
}

export function ReleaseCard({ album, priority }: { album: AlbumSummary; priority?: boolean }) {
  const t = useTranslations('album.type');
  return (
    <MediaCard
      href={`/album/${album.id}`}
      title={album.title}
      subtitle={`${album.artists.map((a) => a.name).join(', ')} • ${t(album.type)}`}
      coverUrl={album.coverUrl}
      contextId={album.id}
      source="album"
      queryKey={qk.album(album.id)}
      loadTracks={async () => (await api.album(album.id)).tracks}
      priority={priority}
    />
  );
}

export function PlaylistCard({ playlist }: { playlist: PlaylistSummary }) {
  const t = useTranslations('playlist');
  return (
    <MediaCard
      href={`/playlist/${playlist.id}`}
      title={playlist.title}
      subtitle={
        playlist.description ?? t('by', { name: playlist.owner?.displayName || 'ZoʻrNavo' })
      }
      coverUrl={playlist.coverUrl}
      contextId={playlist.id}
      source="playlist"
      queryKey={qk.playlist(playlist.id)}
      loadTracks={async () => (await api.playlist(playlist.id)).tracks}
    />
  );
}

export function ArtistCard({ artist }: { artist: ArtistSummary }) {
  const t = useTranslations();
  return (
    <MediaCard
      href={`/artist/${artist.id}`}
      title={artist.name}
      subtitle={t(artist.ai ? 'common.aiArtist' : 'artist.label')}
      coverUrl={artist.avatarUrl}
      contextId={artist.id}
      source="artist"
      queryKey={qk.artist(artist.id)}
      loadTracks={async () => (await api.artist(artist.id)).topTracks}
      round
    />
  );
}

export function GenreTile({
  genre,
  className,
  href,
}: {
  genre: Genre;
  className?: string;
  /** Kayfiyat kartochkasi uchun `/mood/<id>` (standart: `/genre/<id>`). */
  href?: string;
}) {
  return (
    <Link
      href={href ?? `/genre/${genre.id}`}
      className={cn(
        'group relative flex aspect-[16/10] items-start overflow-hidden rounded-xl p-4 outline-none transition-transform duration-200 hover:scale-[1.02] focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98]',
        className,
      )}
      style={{ background: `linear-gradient(135deg, ${genre.colors[0]}, ${genre.colors[1]})` }}
    >
      <span className="relative z-10 text-lg font-bold leading-tight text-white drop-shadow-sm [overflow-wrap:anywhere] md:text-xl">
        {genre.name}
      </span>
      <span
        aria-hidden
        className="absolute -bottom-6 -right-6 size-28 rotate-[25deg] rounded-xl bg-white/15 shadow-2xl transition-transform duration-300 group-hover:rotate-[15deg] group-hover:scale-110"
      />
      <span
        aria-hidden
        className="absolute -bottom-2 right-10 size-14 rounded-full border-[6px] border-black/15"
      />
    </Link>
  );
}
