/**
 * react-native-track-player uchun Expo config plugin.
 * - iOS: fonda audio (UIBackgroundModes: audio) — app.config.ts da ham bor, bu yerda kafolat uchun.
 * - Android: media playback foreground service ruxsatlari (Android 14+).
 * RNTP'ning o'z manifesti servisni e'lon qiladi; biz faqat ilova darajasidagi sozlamalarni qo'shamiz.
 */
const { withInfoPlist, withAndroidManifest, AndroidConfig } = require('expo/config-plugins');

const PERMISSIONS = [
  'android.permission.WAKE_LOCK',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
];

function withTrackPlayer(config) {
  config = withInfoPlist(config, (cfg) => {
    const modes = new Set(cfg.modResults.UIBackgroundModes ?? []);
    modes.add('audio');
    cfg.modResults.UIBackgroundModes = Array.from(modes);
    return cfg;
  });
  config = withAndroidManifest(config, (cfg) => {
    AndroidConfig.Permissions.ensurePermissions(cfg.modResults, PERMISSIONS);
    return cfg;
  });
  return config;
}

module.exports = withTrackPlayer;
