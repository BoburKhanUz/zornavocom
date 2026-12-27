import { Asset } from 'expo-asset';
import { DEMO_AUDIO_MODULES } from './audioAssets';

/**
 * Mock rejimi uchun ilova ichidagi demo audio (assets/source/gen-demo-audio.py bilan sintez qilingan,
 * mualliflik huquqi muammosi yo'q). Tashqi hostlarga bog'liq emas — offline ham ishlaydi.
 */

/** Demo treklar soni (assets/audio/demo-1..3.mp3; fayllar `audioAssets.ts` da — faqat mock bundle'da). */
const DEMO_AUDIO_COUNT = 3;

export function demoAudioUrl(index: number): string {
  const mod = DEMO_AUDIO_MODULES[Math.abs(index) % DEMO_AUDIO_COUNT];
  try {
    if (mod === undefined) throw new Error('demo audio not bundled'); // mock'siz build (audioAssets.stub.ts)
    const uri = Asset.fromModule(mod).uri;
    // Veb eksportda nisbiy yo'l qaytadi — stream sxemasi to'liq URL talab qiladi.
    if (uri.startsWith('/') && typeof location !== 'undefined')
      return new URL(uri, location.origin).toString();
    return uri;
  } catch {
    return `https://zornavo.com/demo/${(Math.abs(index) % DEMO_AUDIO_COUNT) + 1}.mp3`;
  }
}
