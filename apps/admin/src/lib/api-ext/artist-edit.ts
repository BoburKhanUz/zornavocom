import type { AdminArtistDetail, CatalogArtistPatch, SocialLinks } from '@zornavo/shared';

export const SOCIAL_KEYS = ['instagram', 'telegram', 'youtube', 'tiktok', 'website'] as const;
export type SocialKey = (typeof SOCIAL_KEYS)[number];

export interface ArtistForm {
  name: string;
  bio: string;
  city: string;
  socials: Record<SocialKey, string>;
}

export const formFromArtist = (a: AdminArtistDetail): ArtistForm => ({
  name: a.name,
  bio: a.bio,
  city: a.city ?? '',
  socials: Object.fromEntries(SOCIAL_KEYS.map((k) => [k, a.socials[k] ?? ''])) as Record<
    SocialKey,
    string
  >,
});

/** Faqat o'zgargan maydonlar: sanʼatkor shu payt oʻzi oʻzgartirgan narsaning ustidan yozilmaydi. */
export function artistPatch(
  was: ArtistForm,
  now: ArtistForm,
  images: { avatarUploadId?: string | null; bannerUploadId?: string | null } = {},
): CatalogArtistPatch {
  const p: CatalogArtistPatch = {};
  if (now.name.trim() !== was.name) p.name = now.name.trim();
  if (now.bio.trim() !== was.bio.trim()) p.bio = now.bio.trim() || null;
  if (now.city.trim() !== was.city) p.city = now.city.trim() || null;
  if (SOCIAL_KEYS.some((k) => now.socials[k].trim() !== was.socials[k]))
    p.socials = Object.fromEntries(
      SOCIAL_KEYS.map((k) => [k, now.socials[k].trim()] as const).filter(([, v]) => v),
    ) as SocialLinks;
  if (images.avatarUploadId) p.avatarUploadId = images.avatarUploadId;
  if (images.bannerUploadId) p.bannerUploadId = images.bannerUploadId;
  return p;
}

export const socialOk = (v: string): boolean => {
  if (!v.trim()) return true;
  try {
    return new URL(v.trim()).protocol === 'https:';
  } catch {
    return false;
  }
};

/** "90 123 45 67", "998901234567", "+998 (90) 123-45-67" → "+998901234567"; noto'g'ri bo'lsa null. */
export function uzPhone(v: string): string | null {
  const d = v.replace(/\D/g, '');
  const local = d.length === 9 ? d : d.length === 12 && d.startsWith('998') ? d.slice(3) : null;
  return local ? `+998${local}` : null;
}
