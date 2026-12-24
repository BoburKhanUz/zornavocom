import type { Metadata } from 'next';
import { presaleApi } from '@/components/presale/presale-api';
import { api } from './api';
import { safeUrl } from './utils/safe-url';

export type EntityKind = 'artist' | 'album' | 'track' | 'playlist' | 'genre' | 'mood' | 'video';

/**
 * Ommaviy sahifalar uchun SEO metama'lumotlari (server tomonda): sarlavha, tavsif, OG va canonical.
 * Til URL'da emas (cookie) — har sahifa bitta canonical manzilga ega. Xatoda faqat canonical qoladi.
 */
export async function entityMetadata(kind: EntityKind, id: string): Promise<Metadata> {
  const path = `/${kind}/${encodeURIComponent(id)}`;
  try {
    if (kind === 'artist') {
      const a = await api.artist(id);
      return og(path, a.name, a.bio ?? undefined, a.avatarUrl, 'profile');
    }
    if (kind === 'album') {
      const a = await api.album(id);
      return og(path, `${a.title} — ${a.artists.map((x) => x.name).join(', ')}`, undefined, a.coverUrl, 'music.album');
    }
    if (kind === 'track') {
      const tr = await api.track(id);
      return og(path, `${tr.title} — ${tr.artists.map((x) => x.name).join(', ')}`, undefined, tr.coverUrl, 'music.song');
    }
    if (kind === 'genre') {
      const g = await api.genre(id);
      return og(path, g.name, undefined, null);
    }
    if (kind === 'mood') {
      const m = await api.social.mood(id);
      return og(path, m.name, undefined, null);
    }
    if (kind === 'video') {
      const v = await api.videos.get(id);
      return og(
        `/video/${encodeURIComponent(v.slug || id)}`,
        `${v.title} — ${v.artists.map((x) => x.name).join(', ')}`,
        v.description ?? undefined,
        v.thumbnailUrl,
        'video.other',
      );
    }
    const p = await api.playlist(id);
    return og(path, p.title, p.description ?? undefined, p.coverUrl, 'music.playlist');
  } catch {
    return { alternates: { canonical: path } };
  }
}

type OgType = 'website' | 'profile' | 'music.album' | 'music.song' | 'music.playlist' | 'video.other';

/** "Erta tinglash" sahifasi (artist muxlislarga ulashadigan havola): reliz nomi, artist va muqova — OG/Telegram preview. */
export async function presaleMetadata(id: string, label: string): Promise<Metadata> {
  const path = `/presale/${encodeURIComponent(id)}`;
  try {
    const v = await presaleApi().view(id);
    return og(path, `${v.album.title} — ${v.artist.name} · ${label}`, undefined, v.album.coverUrl, 'music.album');
  } catch {
    return { title: label, alternates: { canonical: path } };
  }
}

function og(path: string, title: string, description: string | undefined, image: string | null, type: OgType = 'website'): Metadata {
  const img = safeUrl(image);
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type, url: path, title, description, images: img && !img.endsWith('.svg') ? [img] : undefined },
    twitter: { card: img ? 'summary_large_image' : 'summary', title, description },
  };
}
