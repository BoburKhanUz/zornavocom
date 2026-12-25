'use client';
import type { ReactNode } from 'react';
import {
  I18nProvider,
  Providers,
  Toaster,
  setRuntimeConfig,
  type RuntimeConfig,
} from '@zornavo/panel-ui';
import type { Locale } from '@zornavo/shared';
import { dictionaries } from '@/lib/dictionaries';

export function RootProviders({
  locale,
  runtime,
  children,
}: {
  locale: Locale;
  runtime: RuntimeConfig;
  children: ReactNode;
}) {
  setRuntimeConfig(runtime);
  return (
    <I18nProvider initialLocale={locale} dictionaries={dictionaries}>
      <Providers>
        {children}
        <Toaster />
      </Providers>
    </I18nProvider>
  );
}
