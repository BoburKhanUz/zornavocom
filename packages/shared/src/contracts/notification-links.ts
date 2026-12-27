import type { NotificationType } from '../domain-enums';
import { legalDocByCode, legalDocBySlug, type LegalSlug } from './legal';

/**
 * Bildirishnoma bosilganda qayerga o'tish (web va mobil uchun yagona mantiq).
 *
 * API/worker `data` maydoniga turli shakllarda yo'nalish yozadi:
 * - `{ route: '/album/<id>' | '/artist/<id>' | '/track/<id>' | '/playlist/<id>' | '/video/<id>' | '/<legal-slug>' | '/settings/privacy' | '/support/<id>' }`
 * - `{ link: '/account/subscription' }` (billing)
 * - `{ trackId, commentId }` (izohga javob), `{ targetType, targetId }` (yangi reliz)
 * - `{ code, versionId }` (huquqiy hujjat), `{ kind: 'security' }` (xavfsizlik hodisasi)
 * - `{ deepLink }` (admin kampaniyasi: ichki yo'l yoki https havola)
 *
 * Natija — platformadan mustaqil "nishon"; har ilova uni o'z marshrutiga aylantiradi.
 * Xavfsizlik: ID'lar faqat `[A-Za-z0-9_-]` (yo'l in'ektsiyasi yo'q), tashqi havola faqat `https:`.
 */
export type NotificationTarget =
  | { kind: 'track' | 'album' | 'artist' | 'playlist' | 'video'; id: string }
  | { kind: 'legal'; slug: LegalSlug }
  | { kind: 'subscription' }
  | { kind: 'privacy' }
  | { kind: 'security' }
  | { kind: 'support'; ticketId: string | null }
  | { kind: 'url'; url: string };

const ENTITY_KINDS = ['track', 'album', 'artist', 'playlist', 'video'] as const;
type EntityKind = (typeof ENTITY_KINDS)[number];
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

const str = (v: unknown): string | null =>
  typeof v === 'string' && v.length > 0 && v.length <= 2048 ? v : null;
const isEntityKind = (k: string): k is EntityKind =>
  (ENTITY_KINDS as readonly string[]).includes(k);

/** Ichki yo'lni (`/album/<id>` kabi) nishonga aylantirish; noma'lum yo'l — null. */
export function targetFromPath(path: string): NotificationTarget | null {
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  let end = path.search(/[?#]/);
  if (end < 0) end = path.length;
  while (end > 0 && path[end - 1] === '/') end--;
  const clean = path.slice(0, end);
  const parts = clean.split('/').filter(Boolean);
  if (parts.length === 2 && isEntityKind(parts[0]) && SAFE_ID.test(parts[1]))
    return { kind: parts[0], id: parts[1] };
  if (parts.length === 1) {
    const doc = legalDocBySlug(parts[0]);
    if (doc) return { kind: 'legal', slug: doc.slug };
    if (parts[0] === 'premium') return { kind: 'subscription' };
  }
  if (clean === '/account/subscription' || clean === '/settings/subscription')
    return { kind: 'subscription' };
  if (clean === '/settings/privacy') return { kind: 'privacy' };
  if (clean === '/settings/security') return { kind: 'security' };
  if (parts[0] === 'support')
    return { kind: 'support', ticketId: parts[1] && SAFE_ID.test(parts[1]) ? parts[1] : null };
  return null;
}

export function notificationTarget(n: {
  type: NotificationType | string;
  data: Record<string, unknown> | null | undefined;
}): NotificationTarget | null {
  const d = n.data ?? {};
  for (const key of ['route', 'link', 'deepLink'] as const) {
    const v = str(d[key]);
    if (!v) continue;
    if (v.startsWith('/')) {
      const t = targetFromPath(v);
      if (t) return t;
    } else if (key === 'deepLink') {
      if (/^https:\/\/[^\s]+$/i.test(v)) return { kind: 'url', url: v };
      // `zornavo://album/<id>` kabi sxemali havola → yo'l.
      const m = /^zornavo:\/\/(.+)$/i.exec(v);
      if (m) {
        const t = targetFromPath(`/${m[1]}`);
        if (t) return t;
      }
    }
  }
  const targetType = str(d.targetType);
  const targetId = str(d.targetId);
  if (targetType && targetId && isEntityKind(targetType) && SAFE_ID.test(targetId))
    return { kind: targetType, id: targetId };
  for (const k of ENTITY_KINDS) {
    const id = str(d[`${k}Id`]);
    if (id && SAFE_ID.test(id)) return { kind: k, id };
  }
  const code = str(d.code);
  if (code) {
    const doc = legalDocByCode(code);
    if (doc) return { kind: 'legal', slug: doc.slug };
  }
  if (d.kind === 'security') return { kind: 'security' };
  if (n.type === 'subscription' || n.type === 'payment') return { kind: 'subscription' };
  return null;
}
