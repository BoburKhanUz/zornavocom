import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
import { isLocale } from '@zornavo/panel-ui/i18n';
import { LOCALE_COOKIE } from '@zornavo/panel-ui/security';
import { readServerRuntimeConfig } from '@zornavo/panel-ui/env';
import { DEFAULT_LOCALE } from '@zornavo/shared';
import { parseMode } from '@/lib/mode';
import { RootProviders } from '@/components/root-providers';
import { serverT } from '@/lib/dictionaries';
import './globals.css';

async function requestLocale() {
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE;
}

export async function generateMetadata(): Promise<Metadata> {
  const t = serverT(await requestLocale());
  return {
    title: { default: 'ZoʻrNavo Studio', template: '%s · ZoʻrNavo Studio' },
    description: t('app.metaDescription'),
    robots: { index: false, follow: false },
    icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
  };
}

export const viewport: Viewport = { themeColor: '#09090b', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [c, h] = await Promise.all([cookies(), headers()]);
  const cookieLocale = c.get(LOCALE_COOKIE)?.value;
  const locale = isLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE;
  const mode = parseMode(h.get('x-studio-mode')) ?? 'artist';
  const nonce = h.get('x-nonce') ?? undefined;
  return (
    <html lang={locale} className="dark" suppressHydrationWarning>
      <body>
        <RootProviders
          locale={locale}
          mode={mode}
          nonce={nonce}
          runtime={readServerRuntimeConfig()}
        >
          {children}
        </RootProviders>
      </body>
    </html>
  );
}
