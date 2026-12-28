/** User-Agent → odam tushunadigan qisqa nom ("Chrome, Windows"). Aniqlanmasa `null`. */
export function deviceLabel(ua: string | null | undefined): string | null {
  if (!ua) return null;
  const app = /zornavo/i.test(ua) || /okhttp|cfnetwork/i.test(ua) ? 'ZoʻrNavo' : null;
  const browser =
    app ??
    (/edg(a|ios)?\//i.test(ua)
      ? 'Edge'
      : /opr\/|opera/i.test(ua)
        ? 'Opera'
        : /yabrowser/i.test(ua)
          ? 'Yandex'
          : /samsungbrowser/i.test(ua)
            ? 'Samsung Internet'
            : /firefox|fxios/i.test(ua)
              ? 'Firefox'
              : /chrome|crios/i.test(ua)
                ? 'Chrome'
                : /safari/i.test(ua)
                  ? 'Safari'
                  : null);
  const os = /iphone/i.test(ua)
    ? 'iPhone'
    : /ipad/i.test(ua)
      ? 'iPad'
      : /android|okhttp/i.test(ua)
        ? 'Android'
        : /windows/i.test(ua)
          ? 'Windows'
          : /cfnetwork/i.test(ua)
            ? 'iPhone'
            : /mac os|macintosh/i.test(ua)
              ? 'Mac'
              : /linux/i.test(ua)
                ? 'Linux'
                : null;
  return [browser, os].filter(Boolean).join(', ') || null;
}
