import {
  Prisma,
  type ContentStatus,
  type MediaAssetStatus,
  type VideoSource,
} from '@prisma/client';
import type { MediaProcessingState, VideoReplacement } from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';

/**
 * Yuklangan klip faylining hayot sikli — API va worker uchun YAGONA mantiq:
 *  - nashr: fayl tayyor bo'lmasa klip `scheduled` holatiga o'tadi va tayyor bo'lgach `published` bo'ladi
 *    (worker — qayta ishlash tugashi bilan, outbox dispatcher — har daqiqa: zaxira va premyera vaqti);
 *  - almashtirish: yangi fayl `videos.metadata.replacement` da kutadi, tayyor va ruxsat berilgan bo'lsa ko'rsatkich
 *    (`original_asset_id`) bitta tranzaksiyada almashadi. Xato/rad — eski fayl qoladi.
 * Qulflash tartibi doim bir xil: avval video qatori, keyin media asset.
 */

/** Ijro etish mumkin bo'lgan klip: YouTube yoki fayli tayyor. Tinglovchi so'rovlari shu shartni qo'shadi. */
export const PLAYABLE_VIDEO_WHERE = {
  OR: [{ source: 'youtube' }, { original: { is: { status: 'ready', deletedAt: null } } }],
} satisfies Prisma.VideoWhereInput;

type Db = Prisma.TransactionClient;
type VideoFileRef = { source: VideoSource; originalAssetId: string | null };

/** `videos.metadata.replacement` (faqat server yozadi). */
export interface StoredReplacement {
  /** Kutilayotgan yangi fayl; xato yoki rad etilgandan keyin — null (faqat xabar qoladi). */
  assetId: string | null;
  fileName: string | null;
  requestedAt: string;
  origin: 'studio' | 'admin';
  /** false — moderator qarori kutilmoqda. */
  approved: boolean;
  moderationItemId: string | null;
  outcome?: 'failed' | 'rejected';
  error?: string | null;
}

/** Moderator hali qaror qilmagan element holatlari. */
const REVIEWING = ['pending', 'in_review', 'escalated'] as const;

const asObject = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export function readReplacement(metadata: unknown): StoredReplacement | null {
  const r = asObject(metadata).replacement;
  return r && typeof r === 'object' ? (r as StoredReplacement) : null;
}

/** Hali yakunlanmagan (tayyorlanayotgan yoki moderatsiyadagi) almashtirish. */
export function pendingReplacement(metadata: unknown): StoredReplacement | null {
  const r = readReplacement(metadata);
  return r?.assetId ? r : null;
}

export function writeReplacement(
  metadata: unknown,
  replacement: StoredReplacement | null,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  const { replacement: _old, ...rest } = asObject(metadata);
  if (replacement) return { ...rest, replacement } as unknown as Prisma.InputJsonValue;
  return Object.keys(rest).length ? (rest as Prisma.InputJsonValue) : Prisma.DbNull;
}

export function replacementView(metadata: unknown): VideoReplacement | null {
  const r = readReplacement(metadata);
  if (!r) return null;
  return {
    state: r.outcome ?? (r.approved ? 'processing' : 'in_review'),
    fileName: r.fileName,
    error: r.error ?? null,
    requestedAt: r.requestedAt,
  };
}

export function processingOf(status: MediaAssetStatus | null | undefined): MediaProcessingState {
  if (!status) return 'none';
  if (status === 'ready') return 'ready';
  if (status === 'failed' || status === 'deleted') return 'failed';
  if (status === 'processing') return 'processing';
  return 'pending';
}

export const errorCodeOf = (message: string | null | undefined) =>
  (message ?? 'FAILED').split(':')[0]!.slice(0, 64);

/** Studio va admin uchun fayl holati maydonlari (bir xil hisoblanadi). */
export function videoFileView(v: {
  source: VideoSource;
  status: ContentStatus;
  metadata: unknown;
  original: { status: MediaAssetStatus; errorMessage: string | null } | null;
}): {
  processing: MediaProcessingState;
  processingError: string | null;
  publishPending: boolean;
  replacement: VideoReplacement | null;
} {
  const processing = v.source === 'youtube' ? 'ready' : processingOf(v.original?.status);
  return {
    processing,
    processingError: v.original?.status === 'failed' ? errorCodeOf(v.original.errorMessage) : null,
    publishPending:
      (v.status === 'scheduled' || v.status === 'published') &&
      (processing === 'pending' || processing === 'processing'),
    replacement: replacementView(v.metadata),
  };
}

/**
 * Nashrga ruxsat berilganda holat: ijro etsa bo'ladi → `published`, hali tayyorlanmoqda → `scheduled` (tayyor bo'lgach
 * o'zi ochiladi). Fayli yo'q yoki ishlov xatosi bo'lsa nashr qilinmaydi.
 */
export async function statusOnPublish(
  db: Db,
  v: VideoFileRef,
): Promise<Extract<ContentStatus, 'published' | 'scheduled'>> {
  if (v.source === 'youtube') return 'published';
  const a = v.originalAssetId
    ? await db.mediaAsset.findUnique({
        where: { id: v.originalAssetId },
        select: { status: true, deletedAt: true },
      })
    : null;
  if (!a || a.status === 'pending_upload')
    throw Errors.badRequest('UPLOAD_NOT_COMPLETE', 'Video fayli yuklanmagan');
  if (a.deletedAt || a.status === 'failed' || a.status === 'deleted')
    throw Errors.conflict(
      'VIDEO_PROCESSING_FAILED',
      "Video faylini qayta ishlab bo'lmadi. Boshqa fayl yuklang",
    );
  return a.status === 'ready' ? 'published' : 'scheduled';
}

/**
 * `scheduled` kliplar: fayli tayyor va reliz vaqti kelgan bo'lsa → `published`. Idempotent (holat sharti).
 * Kesh va qidiruvni chaqiruvchi tranzaksiyadan keyin yangilaydi.
 */
export async function publishReadyVideos(db: Db, assetId?: string): Promise<string[]> {
  const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
    UPDATE videos v SET status = 'published', published_at = COALESCE(v.published_at, now()), updated_at = now()
    WHERE v.status = 'scheduled' AND v.deleted_at IS NULL AND (v.release_at IS NULL OR v.release_at <= now())
      AND (v.source = 'youtube' OR EXISTS (
        SELECT 1 FROM media_assets a
        WHERE a.id = v.original_asset_id AND a.status = 'ready' AND a.deleted_at IS NULL))
      ${assetId ? Prisma.sql`AND v.original_asset_id = ${assetId}::uuid` : Prisma.empty}
    RETURNING v.id`);
  return rows.map((r) => r.id);
}

export async function lockVideo(db: Db, id: string): Promise<void> {
  await db.$queryRaw(Prisma.sql`SELECT 1 AS ok FROM videos WHERE id = ${id}::uuid FOR UPDATE`);
}

/** Shu faylga bog'liq kliplar (joriy fayl yoki kutilayotgan almashtirish) — asset o'zgarishidan OLDIN qulflanadi. */
export async function lockVideosOfAsset(db: Db, assetId: string): Promise<void> {
  await db.$queryRaw(Prisma.sql`
    SELECT 1 AS ok FROM videos
    WHERE original_asset_id = ${assetId}::uuid
      OR id = (SELECT owner_entity_id FROM media_assets WHERE id = ${assetId}::uuid AND owner_entity_type = 'video')
    ORDER BY id FOR UPDATE`);
}

/**
 * Endi kerak bo'lmagan klip fayli: asl fayl va variantlari `deleted` — obyektlarni mavjud `stale-uploads-gc` vazifasi
 * bir kundan keyin o'chiradi (ochiq ijro seanslari uzilmaydi). Fayl boshqa klipda ishlatilsa — tegilmaydi.
 */
export async function retireVideoFile(db: Db, assetId: string): Promise<void> {
  if (await db.video.count({ where: { originalAssetId: assetId } })) return;
  const a = await db.mediaAsset.findUnique({ where: { id: assetId }, select: { metadata: true } });
  if (!a) return;
  const now = new Date();
  const gone = { status: 'deleted' as const, deletedAt: now };
  await db.mediaAsset.updateMany({ where: { parentId: assetId, deletedAt: null }, data: gone });
  await db.mediaAsset.update({
    where: { id: assetId },
    data: {
      ...gone,
      metadata: { ...asObject(a.metadata), replacedAt: now.toISOString() } as Prisma.InputJsonValue,
    },
  });
}

/** Klipni yangi faylga o'tkazish (davomiylik va avtomatik muqova bilan). Qo'lda qo'yilgan muqova saqlanadi. */
export async function switchVideoFile(db: Db, videoId: string, assetId: string): Promise<void> {
  const v = await db.video.findUniqueOrThrow({
    where: { id: videoId },
    select: {
      originalAssetId: true,
      metadata: true,
      thumbnailAssetId: true,
      thumbnail: { select: { kind: true } },
    },
  });
  const a = await db.mediaAsset.findUniqueOrThrow({
    where: { id: assetId },
    select: { durationMs: true },
  });
  const autoThumb = !v.thumbnailAssetId || v.thumbnail?.kind === 'video_thumbnail';
  const thumb = autoThumb
    ? await db.mediaAsset.findFirst({
        where: { parentId: assetId, kind: 'video_thumbnail', status: 'ready', deletedAt: null },
        select: { id: true },
      })
    : null;
  await db.video.update({
    where: { id: videoId },
    data: {
      originalAssetId: assetId,
      durationMs: a.durationMs,
      ...(autoThumb ? { thumbnailAssetId: thumb?.id ?? null } : {}),
      metadata: writeReplacement(v.metadata, null),
    },
  });
  if (v.originalAssetId && v.originalAssetId !== assetId)
    await retireVideoFile(db, v.originalAssetId);
}

/** Almashtirish bekor: yangi fayl o'chiriladi, eski fayl ijroda qoladi, sababi kabinetda ko'rinadi. */
export async function dropReplacement(
  db: Db,
  v: { id: string; metadata: Prisma.JsonValue },
  r: StoredReplacement,
  outcome: 'failed' | 'rejected',
  error: string | null = null,
): Promise<void> {
  await db.video.update({
    where: { id: v.id },
    data: { metadata: writeReplacement(v.metadata, { ...r, assetId: null, outcome, error }) },
  });
  if (r.assetId) await retireVideoFile(db, r.assetId);
  // Yaroqsiz faylni moderator endi ko'rib chiqmaydi (rad etishda element allaqachon hal qilingan).
  if (r.moderationItemId)
    await db.moderationItem.updateMany({
      where: { id: r.moderationItemId, status: { in: [...REVIEWING] } },
      data: { status: 'cancelled', resolvedAt: new Date() },
    });
}

/** Element tasdiqlangan, lekin belgi yangilanmagan (yangilanish paytida qarorni ilovaning eski nusxasi bajargan). */
async function approvedElsewhere(db: Db, r: StoredReplacement): Promise<boolean> {
  if (!r.moderationItemId) return false;
  return Boolean(
    await db.moderationItem.count({ where: { id: r.moderationItemId, status: 'approved' } }),
  );
}

/**
 * Kutilayotgan almashtirishni yakunlash: fayl xato — bekor; tayyor va ruxsat berilgan — almashadi; aks holda kutadi.
 * Qayta ishlash tugaganda, moderator tasdiqlaganda, so'rov paytida (fayl allaqachon tayyor bo'lsa) va dispatcherda
 * chaqiriladi — tartibi muhim emas, idempotent.
 */
export async function settleReplacement(
  db: Db,
  videoId: string,
): Promise<'switched' | 'failed' | 'waiting' | null> {
  await lockVideo(db, videoId);
  const v = await db.video.findFirst({
    where: { id: videoId, deletedAt: null },
    select: { id: true, status: true, metadata: true },
  });
  const r = v && pendingReplacement(v.metadata);
  if (!v || !r?.assetId) return null;
  const a = await db.mediaAsset.findUnique({
    where: { id: r.assetId },
    select: { status: true, deletedAt: true, errorMessage: true },
  });
  if (!a || a.deletedAt || a.status === 'failed') {
    await dropReplacement(db, v, r, 'failed', errorCodeOf(a?.errorMessage));
    return 'failed';
  }
  if (!r.approved && !(await approvedElsewhere(db, r))) {
    const open =
      r.moderationItemId &&
      (await db.moderationItem.count({
        where: { id: r.moderationItemId, status: { in: [...REVIEWING] } },
      }));
    if (open) return 'waiting';
    await dropReplacement(db, v, r, 'rejected');
    return 'failed';
  }
  if (a.status !== 'ready') return 'waiting';
  // Studio qoralamasiga qo'yilgan fayl moderatorsiz jonli klipga o'tib ketmasin.
  if (
    r.origin === 'studio' &&
    !r.moderationItemId &&
    v.status !== 'draft' &&
    v.status !== 'rejected'
  ) {
    await dropReplacement(db, v, r, 'rejected');
    return 'failed';
  }
  await switchVideoFile(db, v.id, r.assetId);
  return 'switched';
}

/**
 * Klip fayli qayta ishlangach (muvaffaqiyat yoki xato) shu tranzaksiyada: kutilayotgan almashtirish yakunlanadi va
 * navbatdagi klip e'lon qilinadi. Qaytadi — ko'rinishi o'zgargan kliplar (kesh va qidiruv uchun).
 */
export async function afterVideoProcessed(db: Db, assetId: string): Promise<string[]> {
  const waiting = await db.video.findMany({
    where: { deletedAt: null, metadata: { path: ['replacement', 'assetId'], equals: assetId } },
    select: { id: true },
  });
  const changed = new Set<string>();
  for (const { id } of waiting)
    if ((await settleReplacement(db, id)) === 'switched') changed.add(id);
  for (const id of await publishReadyVideos(db, assetId)) changed.add(id);
  return [...changed];
}
