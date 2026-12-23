import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { isLocale } from '@zornavo/panel-ui/i18n';
import { LOCALE_COOKIE } from '@zornavo/panel-ui/security';
import { readServerRuntimeConfig } from '@zornavo/panel-ui/env';
import { DEFAULT_LOCALE } from '@zornavo/shared';
import { RootProviders } from '@/components/root-providers';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'ZoʻrNavo Admin', template: '%s · ZoʻrNavo Admin' },
  robots: { index: false, follow: false },
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = { themeColor: '#09090b', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const c = await cookies();
  const cookieLocale = c.get(LOCALE_COOKIE)?.value;
  const locale = isLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE;
  return (
    <html lang={locale} className="dark" suppressHydrationWarning>
      <body>
        <RootProviders locale={locale} runtime={readServerRuntimeConfig()}>
          {children}
        </RootProviders>
      </body>
    </html>
  );
}
