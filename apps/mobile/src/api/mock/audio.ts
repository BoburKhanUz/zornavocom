import { Asset } from 'expo-asset';

/**
 * Mock rejimi uchun ilova ichidagi demo audio (assets/source/gen-demo-audio.py bilan sintez qilingan,
 * mualliflik huquqi muammosi yo'q). Tashqi hostlarga bog'liq emas — offline ham ishlaydi.
 */
const MODULES: number[] = [require('../../../assets/audio/demo-1.mp3'), require('../../../assets/audio/demo-2.mp3'), require('../../../assets/audio/demo-3.mp3')];

export function demoAudioUrl(index: number): string {
  const mod = MODULES[Math.abs(index) % MODULES.length]!;
  try {
    const uri = Asset.fromModule(mod).uri;
    // Veb eksportda nisbiy yo'l qaytadi — stream sxemasi to'liq URL talab qiladi.
    if (uri.startsWith('/') && typeof location !== 'undefined') return new URL(uri, location.origin).toString();
    return uri;
  } catch {
    return `https://zornavo.com/demo/${(Math.abs(index) % MODULES.length) + 1}.mp3`;
  }
}
