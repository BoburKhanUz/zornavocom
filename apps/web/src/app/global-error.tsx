'use client';

import '@fontsource-variable/inter';
import './globals.css';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { LOCALE_COOKIE, defaultLocale, isLocale } from '@/i18n/config';
import { globalErrorMessages } from '@/i18n/global-error';
import { recoverFromChunkError } from '@/lib/chunk-recovery';
import { reportClientError } from '@/lib/observability';

function currentLocale() {
  if (typeof document === 'undefined') return defaultLocale;
  const cookie = document.cookie.match(new RegExp(`(?:^|; )${LOCALE_COOKIE}=([^;]+)`))?.[1];
  if (isLocale(cookie)) return cookie;
  const lang = document.documentElement.lang;
  return isLocale(lang) ? lang : defaultLocale;
}

/** Ildiz layout'ning o'zi yiqilganda — oxirgi himoya. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const [locale] = useState(currentLocale);
  const m = globalErrorMessages[locale];
  useEffect(() => {
    if (!recoverFromChunkError(error)) reportClientError(error);
  }, [error]);
  return (
    <html lang={locale} dir="ltr">
      <body>
        <main
          role="alert"
          className="flex min-h-dvh flex-col items-center justify-center px-6 text-center"
        >
          <h1 className="text-lg font-bold">{m.title}</h1>
          <p className="mt-2 max-w-sm text-sm text-fg-2">{m.description}</p>
          <Button variant="secondary" className="mt-6" onClick={() => window.location.reload()}>
            {m.retry}
          </Button>
        </main>
      </body>
    </html>
  );
}
