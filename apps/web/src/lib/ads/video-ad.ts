import type { AdsApi } from './ads-api';
import {
  createVideoAdSession as createSharedSession,
  type VideoAd,
  type VideoAdSession,
} from '@zornavo/shared';

export type { VideoAdOutcome, VideoAdSession } from '@zornavo/shared';

export function defaultOpenAdUrl(url: string): void {
  // `noopener,noreferrer` — reklama sahifasi `window.opener` orqali bizning varaqni boshqara olmaydi.
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Web pre-roll sessiyasi: umumiy mantiq (`@zornavo/shared` video-ads) + brauzerda xavfsiz ochish. */
export function createVideoAdSession(
  ad: VideoAd,
  deps: {
    api: () => Pick<AdsApi, 'impression' | 'event' | 'click'>;
    openUrl?: (url: string) => void;
  },
): VideoAdSession {
  return createSharedSession(ad, { api: deps.api, openUrl: deps.openUrl ?? defaultOpenAdUrl });
}
