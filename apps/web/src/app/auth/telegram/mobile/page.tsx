import type { Metadata } from 'next';
import { TelegramMobileBridge } from '@/components/auth/telegram-mobile-bridge';

export const metadata: Metadata = { robots: { index: false }, referrer: 'no-referrer' };

/** Telegram OAuth (mobil) `return_to` sahifasi: imzolangan natijani ilovaga (zornavo://) uzatadi. */
export default function Page() {
  return <TelegramMobileBridge />;
}
