import type { Metadata } from 'next';
import { api } from './api';
import { safeUrl } from './utils/safe-url';

/** Ommaviy sahifalar uchun SEO metama'lumotlari (server tomonda). Xatoda umumiy sarlavha qoladi. */
export async function entityMetadata(
  kind: 'artist' | 'album' | 'track' | 'playlist',
  id: string,
): Promise<Metadata> {
  try {
    if (kind === 'artist') {
      const a = await api.artist(id);
      return og(a.name, a.bio ?? undefined, a.avatarUrl);
    }
    if (kind === 'album') {
      const a = await api.album(id);
      return og(`${a.title} — ${a.artists.map((x) => x.name).join(', ')}`, undefined, a.coverUrl);
    }
    if (kind === 'track') {
      const tr = await api.track(id);
      return og(
        `${tr.title} — ${tr.artists.map((x) => x.name).join(', ')}`,
        undefined,
        tr.coverUrl,
      );
    }
    const p = await api.playlist(id);
    return og(p.title, p.description ?? undefined, p.coverUrl);
  } catch {
    return {};
  }
}

function og(title: string, description: string | undefined, image: string | null): Metadata {
  const img = safeUrl(image);
  return {
    title,
    description,
    openGraph: { title, description, images: img && !img.endsWith('.svg') ? [img] : undefined },
  };
}
