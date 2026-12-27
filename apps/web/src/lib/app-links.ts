/**
 * Universal links (iOS) va App Links (Android) fayllari: `/.well-known/apple-app-site-association`,
 * `/.well-known/assetlinks.json`. Qiymatlar konteyner muhitidan (bitta image — staging/prod):
 * - `APP_LINKS_APPLE_TEAM_ID` — Apple Developer Team ID (10 belgi);
 * - `APP_LINKS_IOS_BUNDLE_IDS` — vergul bilan (standart `com.zornavo.app`);
 * - `APP_LINKS_ANDROID_PACKAGE` — standart `com.zornavo.app`;
 * - `APP_LINKS_ANDROID_SHA256` — imzo sertifikati SHA-256 barmoq izlari (vergul bilan; Play App Signing + upload kaliti).
 * Sozlanmagan bo'lsa fayl 404 qaytaradi (noto'g'ri appID keshlanib qolmasligi uchun).
 */

/** Ilova ochadigan yo'llar — `apps/mobile/src/lib/deeplink.ts` ROUTES bilan mos. */
export const APP_LINK_PATHS = [
  '/track/*',
  '/album/*',
  '/artist/*',
  '/playlist/*',
  '/collection/*',
  '/user/*',
  '/u/*',
  '/video/*',
  '/mood/*',
  '/s/*',
  '/discover-weekly',
  '/premium',
  '/premium/*',
  '/notifications',
  '/notifications/*',
] as const;

type Env = Record<string, string | undefined>;
const list = (v: string | undefined) =>
  (v ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

export function appleAppSiteAssociation(env: Env = process.env): object | null {
  const team = env.APP_LINKS_APPLE_TEAM_ID?.trim();
  if (!team || !/^[A-Z0-9]{10}$/.test(team)) return null;
  const bundles = list(env.APP_LINKS_IOS_BUNDLE_IDS);
  const appIDs = (bundles.length ? bundles : ['com.zornavo.app']).map((b) => `${team}.${b}`);
  return {
    applinks: {
      details: [{ appIDs, components: APP_LINK_PATHS.map((p) => ({ '/': p })) }],
    },
    webcredentials: { apps: appIDs },
  };
}

const SHA256 = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export function assetLinks(env: Env = process.env): object[] | null {
  const fingerprints = list(env.APP_LINKS_ANDROID_SHA256).map((f) => f.toUpperCase());
  if (!fingerprints.length || !fingerprints.every((f) => SHA256.test(f))) return null;
  return [
    {
      relation: [
        'delegate_permission/common.handle_all_urls',
        'delegate_permission/common.get_login_creds',
      ],
      target: {
        namespace: 'android_app',
        package_name: env.APP_LINKS_ANDROID_PACKAGE?.trim() || 'com.zornavo.app',
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

export function jsonOr404(body: unknown): Response {
  if (!body)
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
