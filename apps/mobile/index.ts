/**
 * Ilova kirish nuqtasi:
 *  1) produksiyada console.log/info/debug o'chiriladi (maxfiy ma'lumot logga tushmasin);
 *  2) react-native-track-player playback service ro'yxatdan o'tadi (lock screen, Bluetooth);
 *  3) so'ng Expo Router ishga tushadi.
 */
import { silenceConsoleInProduction } from './src/lib/logger';
import { registerPlaybackService } from './src/player/service';

silenceConsoleInProduction();
registerPlaybackService();

// require (import emas) — ES importlar ko'tariladi, bizga esa yuqoridagi chaqiriqlardan KEYIN kerak.
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('expo-router/entry');
