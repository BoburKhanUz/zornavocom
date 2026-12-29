/**
 * I-5 (ACCEPTANCE-REPORT): wizard qoralamasi serverga TO'LIQ saqlanadi — til, muqova, mualliflik qatori, UPC va
 * treklar (yuklangan audio, til, mualliflar). Avval faqat tur/nom/janr saqlanib, "Davom ettirish" qolganini yo'qotardi.
 *
 * Lokal trek id'lari (wizard `localId`) → serverdagi trek id'lari reliz bo'yicha eslab qolinadi, aks holda har avtomatik
 * saqlash treklarni qayta yaratardi.
 */
import type { ReleaseDraft } from '@zornavo/shared';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuidLike = (v: string | undefined | null): v is string => Boolean(v && UUID.test(v));
const ISRC = /^[A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5}$/;
const UPC = /^\d{12,13}$/;
const LANGS = ['uz', 'ru', 'en', 'tg', 'kk', 'tr', 'other'] as const;
type Lang = (typeof LANGS)[number];
const isLang = (v: unknown): v is Lang =>
  typeof v === 'string' && (LANGS as readonly string[]).includes(v);

const TRACKS_KEY = 'zn.wizard.tracks';
type TrackMap = Record<string, Record<string, string>>;

function readMap(): TrackMap {
  try {
    return JSON.parse(localStorage.getItem(TRACKS_KEY) ?? '{}') as TrackMap;
  } catch {
    return {};
  }
}

/** Lokal trek id → server trek id (shu reliz uchun). Server id'li trek o'zini qaytaradi. */
export function serverTrackId(releaseId: string, localId: string | undefined): string | undefined {
  if (!localId) return undefined;
  if (isUuidLike(localId)) return localId;
  return readMap()[releaseId]?.[localId];
}

export function rememberTrackIds(releaseId: string, pairs: [localId: string, serverId: string][]) {
  const m = readMap();
  m[releaseId] = {
    ...(m[releaseId] ?? {}),
    ...Object.fromEntries(pairs.filter(([l]) => !isUuidLike(l))),
  };
  localStorage.setItem(TRACKS_KEY, JSON.stringify(m));
}

export function forgetTrackIds(releaseId: string) {
  const m = readMap();
  delete m[releaseId];
  localStorage.setItem(TRACKS_KEY, JSON.stringify(m));
}

/**
 * Qoralama → `PATCH /studio/releases/:id` tanasi. Faqat API qabul qiladigan (to'liq kiritilgan) qiymatlar yuboriladi:
 * chala ISRC/UPC, yuklanmagan muqova va nomsiz trek o'tkazib yuboriladi — avtomatik saqlash 400 bilan yiqilmasin.
 * `tracks` faqat bitta ham nomli trek bo'lsa yuboriladi (ro'yxat serverda to'liq almashtiriladi).
 */
export function draftPatchBody(
  d: ReleaseDraft,
  idOf: (localId: string | undefined) => string | undefined,
) {
  const body: Record<string, unknown> = {};
  if (d.title?.trim()) body.title = d.title.trim();
  if (isUuidLike(d.genreId)) body.genreId = d.genreId;
  if (isLang(d.language)) body.language = d.language;
  if (isUuidLike(d.coverUploadId)) body.coverUploadId = d.coverUploadId;
  if (d.copyrightLine !== undefined)
    body.copyrightLine = d.copyrightLine.trim() ? d.copyrightLine.trim().slice(0, 200) : null;
  if (d.upc !== undefined && (d.upc === '' || UPC.test(d.upc))) body.upc = d.upc || null;
  const tracks = (d.tracks ?? []).filter((t): t is NonNullable<typeof t> =>
    Boolean(t?.title?.trim()),
  );
  if (tracks.length) {
    body.tracks = tracks.map((t) => {
      const id = idOf(t.id);
      return {
        ...(id ? { id } : {}),
        title: t.title!.trim().slice(0, 200),
        ...(t.version?.trim() ? { version: t.version.trim().slice(0, 80) } : {}),
        ...(isUuidLike(t.audioUploadId) ? { audioUploadId: t.audioUploadId } : {}),
        ...(!id && t.durationSec && t.durationSec > 0
          ? { durationSec: Math.round(t.durationSec) }
          : {}),
        explicit: t.explicit ?? false,
        ...(t.isrc && ISRC.test(t.isrc) ? { isrc: t.isrc } : {}),
        ...(isLang(t.language) ? { language: t.language } : {}),
        credits: (t.credits ?? [])
          .filter((c): c is NonNullable<typeof c> => Boolean(c?.role && c.name?.trim()))
          .map((c) => ({
            role: c.role,
            name: c.name!.trim(),
            ...(isUuidLike(c.artistId) ? { artistId: c.artistId } : {}),
          })),
        ...(t.moodIds ? { moodIds: t.moodIds.filter(isUuidLike) } : {}),
        ...(t.activities ? { activities: t.activities } : {}),
        // Maydon yo'q bo'lsa (eski qoralama) serverdagi ishtirokchilar ro'yxatiga tegilmaydi.
        ...(t.featuredArtists
          ? { featuredArtistIds: t.featuredArtists.map((a) => a?.id).filter(isUuidLike) }
          : {}),
      };
    });
  }
  return body;
}
