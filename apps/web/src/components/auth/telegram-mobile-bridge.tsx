'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

/** Mobil ilova sxemasi (apps/mobile/app.config.ts `scheme`). */
const APP_RETURN_URL = 'zornavo://auth/telegram';

/**
 * Telegram OAuth natijasi `#tgAuthResult=<base64>` fragmentida keladi (serverga yuborilmaydi).
 * Sahifa uni o'zgartirmasdan ilovaga uzatadi; imzoni API (`POST /auth/telegram`) tekshiradi.
 * Faqat kutilgan ko'rinishdagi fragment uzatiladi (ochiq redirect yo'q — manzil doimiy).
 */
export function TelegramMobileBridge() {
  const t = useTranslations('auth.action');
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    const m = /^#tgAuthResult=([A-Za-z0-9_\-+/=%]{1,4096})$/.exec(window.location.hash);
    if (!m) return;
    const url = `${APP_RETURN_URL}#tgAuthResult=${m[1]}`;
    setTarget(url);
    window.location.replace(url);
  }, []);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-fg-2" role="status">
        {target ? t('telegramReturning') : t('telegramFailed')}
      </p>
      {target && (
        <a href={target} className="font-semibold text-accent underline-offset-2 hover:underline">
          {t('openApp')}
        </a>
      )}
    </main>
  );
}
