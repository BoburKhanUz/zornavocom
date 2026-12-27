import { skipLimitDetailsSchema } from '@zornavo/shared';
import { isApiError } from '@/api/errors';
import { logger } from '@/lib/logger';
import { toPrepared, type StreamInfoLike } from '@/lib/streamUrls';
import type { SkipDecision } from '@/player/store';
import type { QueueItem } from '@/player/types';

export const SKIP_LIMIT_CODE = 'SKIP_LIMIT_REACHED';

/**
 * Server skip limiti: "keyingi" bosilganda keyingi trek uchun `GET /tracks/:id/stream?skip=1` so'raladi.
 * Server bepul tarifda soatlik limitni hisoblaydi (`free_skip_limit_per_hour`, 0 — cheksiz) va oshsa
 * `429 SKIP_LIMIT_REACHED` qaytaradi. Tarmoq/boshqa xatoda ruxsat beriladi (mahalliy hisob baribir ishlaydi).
 */
export function createSkipAuthorizer(
  stream: (trackId: string, opts: { skip: boolean }) => Promise<unknown>,
) {
  const asStream = (r: unknown): StreamInfoLike | null =>
    typeof r === 'object' && r !== null && typeof (r as { url?: unknown }).url === 'string'
      ? (r as StreamInfoLike)
      : null;
  return async (target: QueueItem): Promise<SkipDecision> => {
    try {
      const r = asStream(await stream(target.id, { skip: true }));
      // Javobdagi yangi imzolangan havola navbat elementiga qo'yiladi (stream qayta so'ralmaydi).
      return r ? { ok: true, stream: toPrepared(r) } : { ok: true };
    } catch (e) {
      if (isApiError(e) && e.code === SKIP_LIMIT_CODE) {
        const d = skipLimitDetailsSchema.safeParse(e.details ?? {});
        return {
          ok: false,
          retryAfterSec: d.success ? d.data.retryAfterSec : null,
          limit: d.success ? (d.data.limit ?? null) : null,
        };
      }
      logger.warn('skip authorize failed, allowing', e);
      return { ok: true };
    }
  };
}
