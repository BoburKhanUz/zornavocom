import { Linking } from 'react-native';

/** Botni ochadi: Telegram ilovasi bo'lsa — ilovada, bo'lmasa brauzerda. Faqat `https://t.me/` havolasi. */
export async function openTelegram(url: string): Promise<void> {
  if (!url.startsWith('https://t.me/')) return;
  await Linking.openURL(url).catch(() => undefined);
}
