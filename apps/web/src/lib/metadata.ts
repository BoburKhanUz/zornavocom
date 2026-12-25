import type { Metadata } from 'next';
import { presaleApi } from '@/components/presale/presale-api';
import { api } from './api';
import { localeAlternates } from './hreflang-server';
import { safeUrl } from './utils/safe-url';

export type EntityKind = 'artist' | 'album' | 'track' | 'playlist' | 'genre' | 'mood' | 'video';

/**
 * Ommaviy sahifalar uchun SEO metama'lumotlari (server tomonda): sarlavha, tavsif, OG va canonical.
 * Til cookie'da; har til uchun `?lang=` manzili hreflang sifatida beriladi (`localeAlternates`). Xatoda faqat
 * canonical/hreflang qoladi.
 */
export async function entityMetadata(kind: EntityKind, id: string): Promise<Metadata> {
  const path = `/${kind}/${encodeURIComponent(id)}`;
  try {
    if (kind === 'artist') {
      const a = await api.artist(id);
      return await og(path, a.name, a.bio ?? undefined, a.avatarUrl, 'profile');
    }
    if (kind === 'album') {
      const a = await api.album(id);
      return await og(
        path,
        `${a.title} — ${a.artists.map((x) => x.name).join(', ')}`,
        undefined,
        a.coverUrl,
        'music.album',
      );
    }
    if (kind === 'track') {
      const tr = await api.track(id);
      return await og(
        path,
        `${tr.title} — ${tr.artists.map((x) => x.name).join(', ')}`,
        undefined,
        tr.coverUrl,
        'music.song',
      );
    }
    if (kind === 'genre') {
      const g = await api.genre(id);
      return await og(path, g.name, undefined, null);
    }
    if (kind === 'mood') {
      const m = await api.social.mood(id);
      return await og(path, m.name, undefined, null);
    }
    if (kind === 'video') {
      const v = await api.videos.get(id);
      return await og(
        `/video/${encodeURIComponent(v.slug || id)}`,
        `${v.title} — ${v.artists.map((x) => x.name).join(', ')}`,
        v.description ?? undefined,
        v.thumbnailUrl,
        'video.other',
      );
    }
    const p = await api.playlist(id);
    return await og(path, p.title, p.description ?? undefined, p.coverUrl, 'music.playlist');
  } catch {
    return { alternates: await localeAlternates(path) };
  }
}

type OgType =
  'website' | 'profile' | 'music.album' | 'music.song' | 'music.playlist' | 'video.other';

/** "Erta tinglash" sahifasi (artist muxlislarga ulashadigan havola): reliz nomi, artist va muqova — OG/Telegram preview. */
export async function presaleMetadata(id: string, label: string): Promise<Metadata> {
  const path = `/presale/${encodeURIComponent(id)}`;
  try {
    const v = await presaleApi().view(id);
    return await og(
      path,
      `${v.album.title} — ${v.artist.name} · ${label}`,
      undefined,
      v.album.coverUrl,
      'music.album',
    );
  } catch {
    return { title: label, alternates: await localeAlternates(path) };
  }
}

async function og(
  path: string,
  title: string,
  description: string | undefined,
  image: string | null,
  type: OgType = 'website',
): Promise<Metadata> {
  const img = safeUrl(image);
  const alternates = await localeAlternates(path);
  return {
    title,
    description,
    alternates,
    openGraph: {
      type,
      url: alternates.canonical,
      title,
      description,
      images: img && !img.endsWith('.svg') ? [img] : undefined,
    },
    twitter: { card: img ? 'summary_large_image' : 'summary', title, description },
  };
}
