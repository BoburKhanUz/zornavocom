import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Muhit: development | preview | production. EAS profillari APP_ENV ni o'rnatadi (eas.json).
 * Maxfiy kalitlar bu yerga ham, EXPO_PUBLIC_* ga ham yozilmaydi — ular bundle ichiga tushadi.
 */
const ENVS = ['development', 'preview', 'production'] as const;
// Ildiz .env dagi APP_ENV=local kabi boshqa qiymatlar development deb hisoblanadi.
const APP_ENV: (typeof ENVS)[number] = (ENVS as readonly string[]).includes(
  process.env.APP_ENV ?? '',
)
  ? (process.env.APP_ENV as (typeof ENVS)[number])
  : 'development';
const IS_PROD = APP_ENV === 'production';

// Production profili mock rejim bilan yig'ilmaydi (soxta OTP/sessiya do'konga chiqib ketmasligi uchun).
if (IS_PROD && (process.env.EXPO_PUBLIC_USE_MOCKS ?? '').trim().toLowerCase() === 'true') {
  throw new Error(
    'APP_ENV=production bilan EXPO_PUBLIC_USE_MOCKS=true taqiqlangan (eas.json production profilini tekshiring)',
  );
}

const suffix = APP_ENV === 'production' ? '' : `.${APP_ENV === 'preview' ? 'preview' : 'dev'}`;
const name =
  APP_ENV === 'production'
    ? 'ZoʻrNavo'
    : APP_ENV === 'preview'
      ? 'ZoʻrNavo (preview)'
      : 'ZoʻrNavo (dev)';

const BG = '#09090b';

/**
 * Android tarqatish turi: `play` (Google Play, standart) yoki `apk` (to'g'ridan-to'g'ri APK). "Erta tinglash" sotib olish
 * kanali shunga qarab `presale_channel_android_play` yoki `presale_channel_android_apk` sozlamasidan olinadi.
 */
const ANDROID_DISTRIBUTION = process.env.ANDROID_DISTRIBUTION === 'apk' ? 'apk' : 'play';

/**
 * Ixtiyoriy: Sentry/GlitchTip uchun source map yuklash (EAS build). SENTRY_ORG va SENTRY_PROJECT berilganda
 * `@sentry/react-native/expo` plagini qo'shiladi; SENTRY_AUTH_TOKEN (EAS secret) va o'z serverimiz uchun SENTRY_URL
 * plagin/CLI tomonidan muhitdan o'qiladi. Batafsil: docs/OBSERVABILITY.md.
 */
const SENTRY_PLUGIN: [string, Record<string, string | undefined>][] =
  process.env.SENTRY_ORG && process.env.SENTRY_PROJECT
    ? [
        [
          '@sentry/react-native/expo',
          {
            organization: process.env.SENTRY_ORG,
            project: process.env.SENTRY_PROJECT,
            url: process.env.SENTRY_URL || undefined,
          },
        ],
      ]
    : [];

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name,
  slug: 'zornavo',
  owner: process.env.EXPO_OWNER || undefined,
  version: '1.0.0',
  scheme: 'zornavo',
  // Info.plist/manifest barcha yo'nalishlar (iPad Split View talabi); telefon runtime'da portretga qulflanadi,
  // planshet aylanadi — src/lib/orientation.ts, docs/DECISIONS.md.
  orientation: 'default',
  userInterfaceStyle: 'dark',
  backgroundColor: BG,
  icon: './assets/icon.png',
  ios: {
    bundleIdentifier: `com.zornavo.app${suffix}`,
    supportsTablet: true,
    // Sign in with Apple (API `APPLE_CLIENT_IDS` ga shu bundle ID qo'shilishi kerak).
    usesAppleSignIn: true,
    associatedDomains: ['applinks:zornavo.com', 'applinks:www.zornavo.com'],
    infoPlist: {
      UIBackgroundModes: ['audio'],
      // Faqat standart shifrlash (HTTPS, kontentni himoyalash) — eksport deklaratsiyasidan ozod.
      ITSAppUsesNonExemptEncryption: false,
      // ATS: produksiyada faqat HTTPS. Dev'da lokal tarmoqdagi API (http://192.168.x.x) ga ruxsat.
      NSAppTransportSecurity: IS_PROD
        ? { NSAllowsArbitraryLoads: false }
        : { NSAllowsArbitraryLoads: false, NSAllowsLocalNetworking: true },
    },
  },
  android: {
    package: `com.zornavo.app${suffix}`,
    // Belgi xavfsiz zonada (markazdan ≤0.295·kanvas): doira/tomchi/squircle niqoblari kesmaydi. Monoxrom — Android 13+ mavzuli ikonkalar.
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      monochromeImage: './assets/adaptive-icon-monochrome.png',
      backgroundColor: BG,
    },
    allowBackup: false,
    // `true` qilinmasin: React Native yangi "orqaga" usulini faqat Android 16+ da eshitadi — Android 13-15 da bosish ilovaga
    // yetib kelmaydi va istalgan ekrandan (to'liq pleyer, albom) ilova yopilib ketadi.
    predictiveBackGestureEnabled: false,
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          { scheme: 'https', host: 'zornavo.com', pathPrefix: '/' },
          { scheme: 'https', host: 'www.zornavo.com', pathPrefix: '/' },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  web: { output: 'single', favicon: './assets/favicon.png', bundler: 'metro' },
  plugins: [
    'expo-router',
    'expo-dev-client',
    'expo-font',
    'expo-localization',
    ['expo-secure-store', { configureAndroidBackup: true }],
    'expo-image',
    // Avatar va pleylist muqovasi uchun faqat galereya (kamera/mikrofon so'ralmaydi).
    [
      'expo-image-picker',
      {
        photosPermission:
          'ZoʻrNavo profil rasmi va pleylist muqovasini tanlash uchun galereyangizga kirishni so‘raydi.',
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
    'expo-apple-authentication',
    'expo-web-browser',
    // Kliplar: fon ijrosi va PiP faqat Premium uchun yoqiladi (player.staysActiveInBackground ilovada boshqariladi).
    ['expo-video', { supportsBackgroundPlayback: true, supportsPictureInPicture: true }],
    ['expo-notifications', { icon: './assets/notification-icon.png', color: '#facc15' }],
    [
      'expo-splash-screen',
      // splash-icon.png: faqat belgi (radius 76 dp < Android 12+ niqobi 96 dp — hech narsa kesilmaydi). Katta yozuv va
      // animatsiya — JS intro'da (src/components/brand/AnimatedSplash.tsx), u aynan shu joy/o'lchamdan boshlanadi.
      // imageWidth = SPLASH_IMAGE_DP (splashGeometry.ts); o'zgartirilsa build-logo-assets.py dagi SPLASH_DP ham.
      { backgroundColor: BG, image: './assets/splash-icon.png', imageWidth: 200 },
    ],
    'expo-status-bar',
    [
      'expo-build-properties',
      {
        // Produksiyada ochiq matnli (http) trafik taqiqlanadi.
        android: { usesCleartextTraffic: !IS_PROD },
      },
    ],
    // "Erta tinglash": iOS StoreKit 2 / Android Play Billing (native modul — dev client yoki EAS build; Expo Go'da yo'q).
    'expo-iap',
    './plugins/with-track-player',
    // Local native modullar (modules/zornavo-*): offline loopback (faqat 127.0.0.1 uchun http), rington ruxsatlari.
    ['./plugins/with-zornavo-native', { allowCleartextAll: !IS_PROD }],
    ...SENTRY_PLUGIN,
  ],
  experiments: { typedRoutes: false },
  extra: { appEnv: APP_ENV, androidDistribution: ANDROID_DISTRIBUTION },
});
