import '@fontsource-variable/inter';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { preconnect } from 'react-dom';
import { Providers } from '@/components/providers';
import { PwaRegister } from '@/components/pwa-register';
import { readServerRuntimeConfig } from '@/lib/runtime-config';

/**
 * Qidiruv tizimlari egalik tasdig'i (ommaviy qiymatlar, muhitdan). Berilmagani uchun teg chiqarilmaydi.
 */
function siteVerification(): Metadata['verification'] {
  const v = (name: string) => process.env[name]?.trim() || undefined;
  const bing = v('BING_SITE_VERIFICATION');
  return {
    google: v('GOOGLE_SITE_VERIFICATION'),
    yandex: v('YANDEX_SITE_VERIFICATION'),
    ...(bing ? { other: { 'msvalidate.01': bing } } : {}),
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return {
    metadataBase: new URL(readServerRuntimeConfig().siteUrl),
    title: { default: t('title'), template: '%s — ZoʻrNavo' },
    description: t('description'),
    applicationName: 'ZoʻrNavo',
    icons: { icon: '/icon.svg', apple: '/icons/apple-touch-icon.png' },
    appleWebApp: { capable: true, title: 'ZoʻrNavo', statusBarStyle: 'black-translucent' },
    openGraph: {
      siteName: 'ZoʻrNavo',
      type: 'website',
      title: t('title'),
      description: t('description'),
    },
    formatDetection: { telephone: false },
    verification: siteVerification(),
  };
}

export const viewport: Viewport = {
  themeColor: '#09090b',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();
  const runtime = readServerRuntimeConfig();
  // Birinchi muqova va API so'rovi uchun ulanish oldindan ochiladi.
  if (runtime.cdnUrl) preconnect(new URL(runtime.cdnUrl).origin);
  if (!runtime.useMocks)
    preconnect(new URL(runtime.apiUrl).origin, { crossOrigin: 'use-credentials' });
  return (
    <html lang={locale} dir="ltr">
      <body>
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Tashkent">
          <Providers runtime={runtime}>{children}</Providers>
          <PwaRegister />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
