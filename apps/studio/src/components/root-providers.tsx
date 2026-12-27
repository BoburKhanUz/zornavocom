'use client';
import { createContext, useContext, type ReactNode } from 'react';
import {
  I18nProvider,
  Providers,
  Toaster,
  setRuntimeConfig,
  type RuntimeConfig,
} from '@zornavo/panel-ui';
import type { Locale } from '@zornavo/shared';
import { dictionaries } from '@/lib/dictionaries';
import { setApiMode } from '@/lib/api';
import type { StudioMode } from '@/lib/mode';

const ModeCtx = createContext<StudioMode>('artist');
export const useMode = () => useContext(ModeCtx);

export function RootProviders({
  locale,
  mode,
  runtime,
  children,
}: {
  locale: Locale;
  mode: StudioMode;
  nonce?: string;
  runtime: RuntimeConfig;
  children: ReactNode;
}) {
  // Ishga tushish vaqtidagi konfiguratsiya (API manzili va h.k.) — bolalar renderidan oldin o'rnatiladi
  setRuntimeConfig(runtime);
  setApiMode(mode);
  return (
    <I18nProvider initialLocale={locale} dictionaries={dictionaries}>
      <ModeCtx.Provider value={mode}>
        <Providers>
          {children}
          <Toaster />
        </Providers>
      </ModeCtx.Provider>
    </I18nProvider>
  );
}
