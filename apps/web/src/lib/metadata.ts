import type { Locale } from '@zornavo/shared';
import type { Metadata } from 'next';
import { getLocale } from 'next-intl/server';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { presaleApi } from '@/components/presale/presale-api';
import { seoTranslator, type SeoTranslator } from '@/components/seo/i18n';
import { isApiError } from './api/errors';
import { hasSessionHint } from './guest-access';
import { localeAlternates } from './hreflang-server';
import { loadEntity, type EntityData, type EntityKind } from './ssr/loaders';
import { coverVariant } from './utils/cover-variants';
import { formatDuration, yearOf } from './utils/format';
import { safeUrl } from './utils/safe-url';

export type { EntityKind } from './ssr/loaders';

type OgType =
  'website' | 'profile' | 'music.album' | 'music.song' | 'music.playlist' | 'video.other';

const OG_LOCALE: Record<Locale, string> = {
  'uz-Latn': 'uz_UZ',
  'uz-Cyrl': 'uz_UZ',
  ru: 'ru_RU',
  en: 'en_US',
};
/** Rasm bo'lmagan sahifalar uchun brend rasmi (1200×630, `app/opengraph-image.png`). */
const BRAND_IMAGE = { url: '/opengraph-image.png', width: 1200, height: 630, alt: 'ZoʻrNavo' };
const DESCRIPTION_MAX = 160;

/** Tavsif bitta qatorda, so'z o'rtasidan kesilmaydi. */
export function clipDescription(text: string, max = DESCRIPTION_MAX): string {
  const s = text.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:—-]+$/, '')}…`;
}

export const entityPath = (kind: EntityKind, ref: string) => `/${kind}/${encodeURIComponent(ref)}`;

/** So'rov egasi mehmonmi: kirgan foydalanuvchining o'z yopiq pleylistini server ko'rmaydi — unga 404 berilmaydi. */
export async function isGuestRequest(): Promise<boolean> {
  try {
    return !hasSessionHint(await cookies());
  } catch {
    return true;
  }
}

interface EntitySeo {
  /** Kanonik manzildagi qiymat (video — slug, qolganlari — UUID): slug va UUID manzillari bitta sahifa. */
  ref: string;
  title: string;
  description: string;
  image: string | null;
  type: OgType;
  /** Mazmuni yo'q sahifa (bitta ham qo'shiq yo'q) indekslanmaydi. */
  empty: boolean;
}

/** Sahifa turi bo'yicha sarlavha, tavsif va OG. Tavsif faqat haqiqiy ma'lumotdan tuziladi. */
export function describeEntity<K extends EntityKind>(
  kind: K,
  data: EntityData<K>,
  t: SeoTranslator,
): EntitySeo {
  const names = (list: Array<{ name: string }>) => list.map((x) => x.name).join(', ');
  switch (kind) {
    case 'track': {
      const d = data as EntityData<'track'>;
      const artists = names(d.artists);
      const year = yearOf(d.releaseDate);
      const details =
        (d.genre ? t('trackGenre', { genre: d.genre.name }) : '') +
        t('trackDuration', { duration: formatDuration(d.durationSec) }) +
        (year ? t('trackYear', { year }) : '');
      return {
        ref: d.id,
        title: `${d.title} — ${artists}`,
        description: t('track', { title: d.title, artists, details }),
        image: d.coverUrl,
        type: 'music.song',
        empty: false,
      };
    }
    case 'album': {
      const d = data as EntityData<'album'>;
      const artists = names(d.artists);
      return {
        ref: d.id,
        title: `${d.title} — ${artists}`,
        description: t('album', {
          title: d.title,
          artists,
          count: d.tracks.length,
          year: yearOf(d.releaseDate) || 'none',
        }),
        image: d.coverUrl,
        type: 'music.album',
        empty: d.tracks.length === 0,
      };
    }
    case 'artist': {
      const d = data as EntityData<'artist'>;
      return {
        ref: d.id,
        title: d.name,
        description: d.bio?.trim() || t('artist', { name: d.name }),
        image: d.avatarUrl,
        type: 'profile',
        empty: !d.topTracks.length && !d.albums.length,
      };
    }
    case 'video': {
      const d = data as EntityData<'video'>;
      const artists = names(d.artists);
      return {
        ref: d.slug || d.id,
        title: `${d.title} — ${artists}`,
        description: d.description?.trim() || t('video', { title: d.title, artists }),
        image: d.thumbnailUrl,
        type: 'video.other',
        empty: false,
      };
    }
    case 'genre': {
      const d = data as EntityData<'genre'>;
      return {
        ref: d.id,
        title: d.name,
        description: t('genre', { name: d.name }),
        image: null,
        type: 'website',
        empty: !d.topTracks.length && !d.albums.length && !d.playlists.length,
      };
    }
    case 'mood': {
      const d = data as EntityData<'mood'>;
      return {
        ref: d.id,
        title: d.name,
        description: t('mood', { name: d.name }),
        image: null,
        type: 'website',
        empty: !d.tracks.length && !d.playlists.length,
      };
    }
    default: {
      const d = data as EntityData<'playlist'>;
      return {
        ref: d.id,
        title: d.title,
        description:
          d.description?.trim() || t('playlist', { title: d.title, count: d.tracks.length }),
        image: d.coverUrl,
        type: 'music.playlist',
        empty: d.tracks.length === 0,
      };
    }
  }
}

/**
 * Katalog sahifasi metama'lumotlari (server tomonda): sarlavha, tavsif, OG va canonical. Til cookie'da; har til uchun
 * `?lang=` manzili hreflang sifatida beriladi (`localeAlternates`). Obyekt yo'q bo'lsa — "sahifa yo'q" va
 * `noindex`; HTTP 404 statusini `requireEntity` (layout) beradi. API javob bermasa faqat canonical/hreflang qoladi.
 */
export async function entityMetadata(kind: EntityKind, id: string): Promise<Metadata> {
  const locale = (await getLocale()) as Locale;
  const r = await loadEntity(kind, id, locale);
  if (r.status !== 'ok') {
    if (r.status === 'not_found' && (await isGuestRequest())) notFound();
    return { alternates: await localeAlternates(entityPath(kind, id)) };
  }
  const t = seoTranslator(locale);
  const e = describeEntity(kind, r.data, t);
  return og({
    path: entityPath(kind, e.ref),
    title: e.title,
    description: e.description,
    image: e.image ? { url: e.image, alt: t('coverAlt', { title: e.title }) } : null,
    type: e.type,
    locale,
    square: kind !== 'video',
    index: !e.empty,
  });
}

type StaticPage = 'charts' | 'genres' | 'search';

/** Ro'yxat va xizmat sahifalari: o'z tavsifi, OG manzili va sarlavhasi (umumiy bosh sahifanikini meros olmaydi). */
export async function pageMetadata(
  path: string,
  title: string,
  text: StaticPage | { description: string },
  opts: { index?: boolean; absoluteTitle?: boolean } = {},
): Promise<Metadata> {
  const locale = (await getLocale()) as Locale;
  const description = typeof text === 'string' ? seoTranslator(locale)(text) : text.description;
  const meta = await og({ path, title, description, image: null, locale, index: opts.index });
  return opts.absoluteTitle ? { ...meta, title: { absolute: title } } : meta;
}

/** "Erta tinglash" sahifasi (artist muxlislarga ulashadigan havola): reliz nomi, artist va muqova — OG/Telegram preview. */
export async function presaleMetadata(id: string, label: string): Promise<Metadata> {
  const path = `/presale/${encodeURIComponent(id)}`;
  try {
    const v = await presaleApi().view(id);
    const title = `${v.album.title} — ${v.artist.name} · ${label}`;
    return await og({
      path,
      title,
      image: v.album.coverUrl ? { url: v.album.coverUrl, alt: title } : null,
      type: 'music.album',
      square: true,
    });
  } catch (e) {
    const missing = isApiError(e) && (e.statusCode === 404 || e.statusCode === 400);
    return {
      title: label,
      alternates: await localeAlternates(path),
      ...(missing ? { robots: { index: false } } : {}),
    };
  }
}

async function og({
  path,
  title,
  description: raw,
  image,
  type = 'website',
  locale,
  square = false,
  index = true,
}: {
  path: string;
  title: string;
  description?: string;
  image: { url: string; alt: string } | null;
  type?: OgType;
  locale?: Locale;
  /** Kvadrat muqova: keng karta uni kesib qo'yadi — kichik karta beriladi. */
  square?: boolean;
  index?: boolean;
}): Promise<Metadata> {
  const url = safeUrl(image?.url);
  // Worker yaratgan reliz muqovasi doim 640×640 JPEG: messenjer rasmni o'zi o'lchamasdan darhol ko'rsatadi.
  const size =
    (type === 'music.song' || type === 'music.album') && coverVariant(url, 640)
      ? { width: 640, height: 640, type: 'image/jpeg' }
      : {};
  const own = image && url && !url.endsWith('.svg') ? { url, alt: image.alt, ...size } : null;
  const description = raw ? clipDescription(raw) : undefined;
  const alternates = await localeAlternates(path);
  return {
    title,
    description,
    alternates,
    openGraph: {
      siteName: 'ZoʻrNavo',
      type,
      url: alternates.canonical,
      title,
      description,
      ...(locale ? { locale: OG_LOCALE[locale] } : {}),
      images: [own ?? BRAND_IMAGE],
    },
    twitter: {
      card: own && square ? 'summary' : 'summary_large_image',
      title,
      description,
      images: [own ?? BRAND_IMAGE],
    },
    ...(index ? {} : { robots: { index: false, follow: true } }),
  };
}
