/**
 * Ilova kirish nuqtasi:
 *  1) produksiyada console.log/info/debug o'chiriladi (maxfiy ma'lumot logga tushmasin);
 *  1a) xatolarni kuzatish (EXPO_PUBLIC_SENTRY_DSN bo'sh — o'chiq);
 *  2) react-native-track-player playback service ro'yxatdan o'tadi (lock screen, Bluetooth);
 *  3) so'ng Expo Router ishga tushadi.
 */
import Constants from 'expo-constants';
import { silenceConsoleInProduction } from './src/lib/logger';
import { initObservability } from './src/lib/observability';
import { registerPlaybackService } from './src/player/service';

silenceConsoleInProduction();
initObservability((Constants.expoConfig?.extra as { appEnv?: string } | undefined)?.appEnv);
registerPlaybackService();

// require (import emas) — ES importlar ko'tariladi, bizga esa yuqoridagi chaqiriqlardan KEYIN kerak.
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('expo-router/entry');
