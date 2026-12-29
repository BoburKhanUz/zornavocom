/**
 * Yuklangan, lekin hali qayta ishlanmagan fayl kalitlari (`media.service`, `studio-uploads.service`): ular yopiq
 * bucket'da turadi, CDN'da yo'q. Worker tugatgach kalit `img/...` ga almashadi.
 */
const UNPROCESSED_KEY = /^\/?(u|studio)\//;

/** Ommaviy rasm (muqova, avatar) havolasi CDN orqali. Audio/video uchun imzolangan havola ishlatiladi (MediaService). */
export function publicMediaUrl(
  cdnBase: string,
  storageKey: string | null | undefined,
): string | null {
  // Tayyor bo'lmagan rasm — null: klient siniq rasm o'rniga o'rinbosar ko'rsatadi (va yopiq kalit oshkor bo'lmaydi).
  if (!storageKey || UNPROCESSED_KEY.test(storageKey)) return null;
  return `${cdnBase.replace(/\/$/, '')}/${storageKey.replace(/^\//, '')}`;
}
