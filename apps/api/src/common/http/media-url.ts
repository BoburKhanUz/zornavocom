/** Ommaviy rasm (muqova, avatar) havolasi CDN orqali. Audio/video uchun imzolangan havola ishlatiladi (MediaService). */
export function publicMediaUrl(
  cdnBase: string,
  storageKey: string | null | undefined,
): string | null {
  if (!storageKey) return null;
  return `${cdnBase.replace(/\/$/, '')}/${storageKey.replace(/^\//, '')}`;
}
