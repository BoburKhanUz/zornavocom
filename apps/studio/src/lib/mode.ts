/**
 * Host bo'yicha kabinet rejimini aniqlash.
 * artist.zornavo.com -> artist, leybl.zornavo.com / label.zornavo.com -> label.
 * Lokal ishlab chiqishda artist.localhost:3001 / leybl.localhost:3001 va ?mode=artist|label.
 */
import { APP_HOSTS } from '@zornavo/shared';

export type StudioMode = 'artist' | 'label';
export const MODE_COOKIE = 'zn_studio_mode';

export function stripPort(host: string): string {
  return host.toLowerCase().replace(/:\d+$/, '');
}

export function isLocalHost(host: string): boolean {
  const h = stripPort(host);
  return h === 'localhost' || h.endsWith('.localhost') || h === '127.0.0.1' || h === '0.0.0.0';
}

export function modeFromHost(host: string | null | undefined): StudioMode | null {
  if (!host) return null;
  const h = stripPort(host);
  const sub = h.split('.')[0];
  if (sub === 'artist') return 'artist';
  if (sub === 'leybl' || sub === 'label') return 'label';
  return null;
}

export function parseMode(v: string | null | undefined): StudioMode | null {
  return v === 'artist' || v === 'label' ? v : null;
}

/**
 * Yakuniy rejim. Override (?mode= yoki cookie) faqat lokal hostlarda yoki rejim host'dan aniqlanmaganda qabul qilinadi —
 * production subdomeni har doim ustun.
 */
export function resolveMode(host: string | null | undefined, override?: string | null): StudioMode {
  const fromHost = modeFromHost(host);
  const ov = parseMode(override);
  if (ov && (!fromHost || (host && isLocalHost(host)))) return ov;
  return fromHost ?? 'artist';
}

/** label.zornavo.com -> leybl.zornavo.com ga doimiy yo'naltirish kerakmi. */
export function canonicalHostRedirect(host: string | null | undefined): string | null {
  if (!host) return null;
  return stripPort(host) === APP_HOSTS.labelAlias ? APP_HOSTS.label : null;
}

/** Boshqa kabinetning manzili (noto'g'ri rol bo'lsa yo'naltirish uchun). */
export function cabinetUrl(
  target: StudioMode,
  currentHost: string,
  protocol = 'https:',
  path = '/',
): string {
  const h = stripPort(currentHost);
  const port = currentHost.match(/:(\d+)$/)?.[1];
  if (isLocalHost(currentHost)) {
    if (h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0')
      return `${path}${path.includes('?') ? '&' : '?'}mode=${target}`;
    return `${protocol}//${target === 'artist' ? 'artist' : 'leybl'}.localhost${port ? `:${port}` : ''}${path}`;
  }
  const parts = h.split('.');
  const base = modeFromHost(h) ? parts.slice(1).join('.') : h;
  return `${protocol}//${target === 'artist' ? 'artist' : 'leybl'}.${base}${path}`;
}
