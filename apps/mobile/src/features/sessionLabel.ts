import type { SessionInfo as Session } from '@zornavo/shared';

/** Sessiya qurilmasini qisqa nom bilan ko'rsatish: deviceName → User-Agent'dan brauzer/OS → platforma. */
export function describeSession(
  s: Pick<Session, 'deviceName' | 'userAgent' | 'platform'>,
): string | null {
  if (s.deviceName?.trim()) return s.deviceName.trim();
  const ua = s.userAgent ?? '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : null;
  const os = /iPhone|iPad/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : null;
  if (browser && os) return `${browser} · ${os}`;
  if (browser || os) return (browser ?? os)!;
  const names: Record<string, string> = {
    ios: 'iOS',
    android: 'Android',
    web: 'Web',
    desktop: 'Desktop',
    tv: 'TV',
    car: 'Car',
  };
  return names[s.platform ?? ''] ?? null;
}

export function sessionIcon(
  platform: string | null,
): 'phone-portrait-outline' | 'desktop-outline' | 'tv-outline' | 'car-outline' | 'globe-outline' {
  if (platform === 'ios' || platform === 'android') return 'phone-portrait-outline';
  if (platform === 'desktop') return 'desktop-outline';
  if (platform === 'tv') return 'tv-outline';
  if (platform === 'car') return 'car-outline';
  return 'globe-outline';
}
